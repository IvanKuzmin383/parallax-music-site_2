import { createHash } from "node:crypto"
import { NextResponse } from "next/server"
import { execute, queryOne } from "@/lib/database"
import { respondWithWalletPayment } from "@/lib/cabinet-wallet-pay"
import type { Order } from "@/lib/orders"

type Checkout = { response: NextResponse } | {
  pay: (order: Order) => Promise<NextResponse>
  cancelBeforePayment: () => Promise<void>
}
const reject = (error: string, status = 409) => ({ response: NextResponse.json({ error }, { status }) })
const checking = "Проверяем предыдущую оплату. Не платите повторно, проверьте историю операций или обратитесь в поддержку."

// Не держим транзакцию во время подготовки файлов или выдачи. При неопределённом
// результате запрос остаётся зарезервирован, повтор не запускает выдачу заново.
export async function beginWalletCheckout(
  userId: string,
  type: string,
  body: Record<string, unknown>,
  price: { amountRub: number; error?: string }
): Promise<Checkout> {
  const { requestId, expectedAmountRub } = body
  if (typeof requestId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
      typeof expectedAmountRub !== "number" || !Number.isFinite(expectedAmountRub) || expectedAmountRub < 0) {
    return reject("Обновите страницу и проверьте сумму перед оплатой.", 400)
  }
  const fingerprint = createHash("sha256").update(JSON.stringify([type, Object.entries(body).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)])).digest("hex")
  const replay = async () => {
    const row = await queryOne<{
      fingerprint: string; order_id: string | null; payment_id: string | null; wallet_balance: number
      state: string | null; status: string | null
    }>(`SELECT r.fingerprint, r.order_id, o.payment_id, o.status, f.state, u.wallet_balance
         FROM wallet_checkout_requests r
         JOIN cabinet_users u ON u.id = r.user_id
         LEFT JOIN orders o ON o.id = r.order_id AND o.user_id = r.user_id
         LEFT JOIN wallet_order_fulfillments f ON f.order_id = o.id AND f.user_id = r.user_id
        WHERE r.user_id = ? AND r.request_id = ?`, [userId, requestId])
    if (!row) return null
    if (row.fingerprint !== fingerprint) return reject("Запрос оплаты уже использован для другого заказа.")
    if (row.status === "failed" && !row.state) return reject("Заказ не оплачен. Проверьте баланс.", 400)
    if (row.state !== "completed" || row.status !== "paid") return reject(checking)
    return { response: NextResponse.json({
      paid: true, orderId: row.order_id, paymentId: row.payment_id, walletBalance: row.wallet_balance,
    }) }
  }
  // Повтор с уже использованным купоном должен вернуть предыдущий результат.
  if (price.error || price.amountRub !== expectedAmountRub) {
    return (await replay()) ?? reject(price.error || "Цена изменилась. Обновите страницу и проверьте новую сумму.", 400)
  }
  const inserted = await execute(
    "INSERT INTO wallet_checkout_requests (user_id, request_id, fingerprint) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
    [userId, requestId, fingerprint]
  )
  if (!inserted) return (await replay()) ?? reject(checking)
  let started = false
  return {
    // Только подтверждённый отказ подготовки заказа. С момента вызова pay
    // исход списания может быть неизвестен, поэтому ключ сохраняется.
    async cancelBeforePayment() {
      if (started) return
      started = true
      await execute(
        `DELETE FROM wallet_checkout_requests
         WHERE user_id = ? AND request_id = ? AND fingerprint = ? AND order_id IS NULL`,
        [userId, requestId, fingerprint])
    },
    async pay(order) {
      if (started) return reject(checking).response
      started = true
      if (!("userId" in order) || order.userId !== userId || order.orderType !== type ||
          Number(order.totalAmount) !== expectedAmountRub) {
        throw new Error("WALLET_CHECKOUT_MISMATCH")
      }
      const linked = await execute(
        "UPDATE wallet_checkout_requests SET order_id = ? WHERE user_id = ? AND request_id = ? AND order_id IS NULL",
        [order.id, userId, requestId]
      )
      if (!linked) return reject(checking).response
      return respondWithWalletPayment(order)
    },
  }
}
