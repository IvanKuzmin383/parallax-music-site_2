import { NextResponse } from "next/server"
import { applyWalletMovement, WalletOperationError, type WalletMovementResult } from "@/lib/cabinet-balance"
import { getSmartlinkById, isReleaseBoundSmartlink, isSmartlinkPubliclyActive } from "@/lib/cabinet-smartlinks"
import { clientExecute, clientQuery, execute, withTransaction } from "@/lib/database"
import { fulfillWalletPaidOrder } from "@/lib/wallet-fulfillment"
import type { Order } from "@/lib/orders"

export function isPayFromBalance(body: Record<string, unknown>): boolean {
  return body.payFromBalance === true
}

/**
 * Кабинет: услуги и пакет Fix можно оплатить с баланса.
 * Карта (T-Bank) - пополнение баланса, подписка и Fix при нулевом балансе.
 */
export async function respondWithWalletPayment(order: Order) {
  const paid = await payOrderFromWallet(order)
  if (!paid.ok) {
    return NextResponse.json({ error: paid.error }, { status: paid.status })
  }
  return NextResponse.json({
    paid: true,
    orderId: paid.orderId,
    paymentId: paid.paymentId,
    walletBalance: paid.walletBalance,
  })
}

export type PayOrderFromWalletResult =
  | { ok: true; orderId: string; paymentId: string; walletBalance: number }
  | { ok: false; error: string; status: number }

type WalletOrderClaim =
  | { kind: "ready" | "completed"; walletBalance: number; paymentId: string }
  | { kind: "blocked"; error: string; status: number }

const needsReview = "Оплата проверяется. Не оплачивайте заказ повторно, обратитесь в поддержку."
const paidReview = "Оплата принята, заказ проверяется. Не оплачивайте его повторно."

async function claimWalletOrder(order: Order, userId: string, amount: number): Promise<WalletOrderClaim> {
  return withTransaction(async (client) => {
    const [current] = await clientQuery<{
      status: string
      user_id: string
      order_type: string
      total_amount: string
      payment_id: string | null
      release_id: string | null
    }>(
      client,
      "SELECT status, user_id, order_type, total_amount, payment_id, release_id FROM orders WHERE id = ? FOR UPDATE",
      [order.id]
    )
    if (!current || current.user_id !== userId || current.order_type !== order.orderType ||
        Number(current.total_amount) !== amount) {
      throw new WalletOperationError("Данные заказа изменились", 409)
    }

    const [task] = await clientQuery<{ state: string }>(
      client,
      "SELECT state FROM wallet_order_fulfillments WHERE order_id = ?",
      [order.id]
    )
    if (task && task.state !== "completed") {
      return { kind: "blocked", error: paidReview, status: 409 }
    }
    const balance = async () => {
      const [user] = await clientQuery<{ wallet_balance: number }>(
        client, "SELECT wallet_balance FROM cabinet_users WHERE id = ?", [userId]
      )
      if (!user) throw new WalletOperationError("Пользователь не найден", 404)
      return user.wallet_balance
    }
    if (current.status === "paid") {
      return {
        kind: "completed",
        paymentId: current.payment_id || `wallet:existing:${order.id}`,
        walletBalance: await balance(),
      }
    }
    if (task || current.status !== "pending" || current.payment_id) {
      throw new WalletOperationError("Заказ недоступен для оплаты с баланса", 409)
    }

    const decline = async (error: string): Promise<WalletOrderClaim> => {
      await clientExecute(client, "UPDATE orders SET status = 'failed' WHERE id = ?", [order.id])
      if (order.orderType === "ai_mastering") {
        await clientExecute(client, `UPDATE ai_mastering_uploads
          SET reason = 'declined', cleanup_after = NOW() WHERE order_id = ? AND reason IS NULL`, [order.id])
      }
      return { kind: "blocked", error, status: 400 }
    }

    if (order.orderType === "tools_smartlink") {
      // Разные запросы из двух вкладок блокируют одну ссылку. После ожидания
      // проверяем отдельным запросом списание, для которого ещё идёт активация.
      const linkId = current.release_id
      if (!linkId || linkId !== order.releaseId) return decline("Смартлинк не найден.")
      const link = await getSmartlinkById(linkId, client)
      if (!link || link.userId !== userId || !link.coverPath) return decline("Проверьте смартлинк и обложку.")
      if (isReleaseBoundSmartlink(link)) return decline("Смартлинк этого релиза не требует оплаты.")
      if (isSmartlinkPubliclyActive(link)) return decline("Смартлинк уже активен.")
      const [inProgress] = await clientQuery(client,
        `SELECT 1 FROM wallet_order_fulfillments w JOIN orders o ON o.id = w.order_id
         WHERE o.order_type = 'tools_smartlink' AND o.release_id = ? AND w.state <> 'completed' LIMIT 1`,
        [linkId])
      if (inProgress) return decline("Активация смартлинка уже проверяется. Не оплачивайте его повторно.")
    }

    // Купон на 100% также требует ровно одной попытки выдачи.
    const couponId = "serviceDetails" in order && order.serviceDetails?.couponId
    if (couponId && amount > 0) await client.query("SAVEPOINT before_coupon_debit")
    let debit: WalletMovementResult | null = null
    if (amount > 0) {
      try {
        debit = await applyWalletMovement(client, {
          userId, amount, type: "service_payment", key: order.id,
          note: `Оплата услуги с баланса (заказ ${order.id})`,
        })
      } catch (error) {
        if (!(error instanceof WalletOperationError) || error.status !== 400) throw error
        return decline(error.message)
      }
    }
    // Списание (включая нулевое) и погашение купона фиксируются вместе.
    // Если другой заказ уже занял купон, откатывается и движение кошелька.
    if (couponId && !debit?.reused) {
      const used = await clientExecute(client, `UPDATE cabinet_coupons
        SET used_at = NOW(), used_order_id = ?
        WHERE id = ? AND user_id = ? AND used_at IS NULL
          AND (expires_at IS NULL OR expires_at > clock_timestamp())`, [order.id, couponId, userId])
      if (!used) {
        if (debit) await client.query("ROLLBACK TO SAVEPOINT before_coupon_debit")
        return decline("Купон уже использован или истёк. Списание отменено.")
      }
    }
    // Старое списание без отметки выдачи нельзя автоматически исполнять заново.
    await clientExecute(
      client,
      "INSERT INTO wallet_order_fulfillments (order_id, user_id, transaction_id, state) VALUES (?, ?, ?, ?)",
      [order.id, userId, debit?.transaction.id ?? null, debit?.reused ? "review" : "pending"]
    )
    if (order.orderType === "ai_mastering") {
      // Исполнение, включая купон и сверку, владеет исходниками с момента фиксации.
      await clientExecute(client, "DELETE FROM ai_mastering_uploads WHERE order_id = ? AND reason IS NULL", [order.id])
    }
    if (debit?.reused) return { kind: "blocked", error: needsReview, status: 409 }
    return {
      kind: "ready",
      paymentId: debit ? `wallet:${debit.transaction.id}` : `wallet:coupon:${order.id}`,
      walletBalance: debit ? debit.walletBalance : await balance(),
    }
  })
}

/** Повторный запрос не вызывает исполнителя до сверки результата первой попытки. */
export async function payOrderFromWallet(order: Order): Promise<PayOrderFromWalletResult> {
  if (!("userId" in order) || !order.userId) {
    return { ok: false, error: "Заказ без пользователя", status: 400 }
  }
  if (order.orderType === "subscription" || order.orderType === "wallet_topup") {
    return { ok: false, error: "Заказ недоступен для оплаты с баланса", status: 400 }
  }
  const amount = Number(order.totalAmount)
  if (!Number.isFinite(amount) || amount < 0 || !order.totalAmount.trim()) {
    return { ok: false, error: "Некорректная сумма заказа", status: 400 }
  }

  let claim: WalletOrderClaim
  try {
    claim = await claimWalletOrder(order, order.userId, amount)
  } catch (error) {
    if (error instanceof WalletOperationError) {
      return { ok: false, error: error.message, status: error.status }
    }
    console.error("[cabinet-wallet-pay] order claim failed", { orderId: order.id, error })
    return { ok: false, error: needsReview, status: 500 }
  }
  if (claim.kind === "blocked") return { ok: false, error: claim.error, status: claim.status }
  const { paymentId, walletBalance } = claim

  if (claim.kind === "ready") {
    try {
      await fulfillWalletPaidOrder({
        order,
        paymentId,
        paidAt: new Date().toISOString(),
        amountRub: order.totalAmount,
      })
      const done = await execute(
        `UPDATE wallet_order_fulfillments SET state = 'completed', updated_at = NOW()
          WHERE order_id = ? AND state = 'pending'
            AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = 'paid' AND payment_id = ?)`,
        [order.id, order.id, paymentId]
      )
      if (!done) throw new Error("WALLET_FULFILLMENT_UNCONFIRMED")
    } catch (error) {
      console.error("[cabinet-wallet-pay] order requires review", { orderId: order.id, error })
      // При недоступной БД исходная запись pending сохранится для сверки.
      await execute(
        "UPDATE wallet_order_fulfillments SET state = 'review', updated_at = NOW() WHERE order_id = ? AND state = 'pending'",
        [order.id]
      ).catch(() => console.error("[cabinet-wallet-pay] review status pending", order.id))
      return { ok: false, error: paidReview, status: 500 }
    }
  }
  return { ok: true, orderId: order.id, paymentId, walletBalance }
}
