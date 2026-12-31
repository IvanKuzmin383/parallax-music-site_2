import type { PoolClient } from "pg"
import { clientExecute, clientQuery, withTransaction } from "@/lib/database"
import { isValidFixPackTracksCount } from "@/lib/fix-pack-pricing"
import { lockCabinetRegistration } from "./cabinet-registration-lock"
import { isEmailConfigured, sendFixPackRegistrationEmail } from "@/lib/email"
import { isStaffNotificationConfigured, notifyStaffInBackground } from "@/lib/form-notifications"
import type { OrderFixPack } from "@/lib/orders"
import { escapeHtml } from "@/lib/telegram"

export type FulfillFixPackOrderParams = {
  order: OrderFixPack
  paymentId: string
  paidAt: string
  amountRub?: string
  provider?: "tbank" | "yookassa" | "wallet"
}

async function grantFixCredits(client: PoolClient, userId: string, count: number) {
  const updated = await clientExecute(client,
    `UPDATE cabinet_users SET subscription_name = 'Fix',
       subscription_expires_at = CASE WHEN subscription_name = 'Fix' THEN subscription_expires_at END,
       subscription_track_limit = COALESCE(subscription_track_limit, 0),
       purchased_tracks_balance = COALESCE(purchased_tracks_balance, 0) + ?
     WHERE id = ? AND NOT is_disabled AND COALESCE(subscription_name, '') IN ('', 'Fix')`,
    [count, userId]
  )
  if (!updated) throw new Error("Не удалось начислить треки Fix")
}

export async function fulfillFixPackOrder(params: FulfillFixPackOrderParams): Promise<void> {
  const { order, paymentId, paidAt } = params
  const orderId = order.id
  const amount = params.amountRub ?? order.totalAmount
  const provider = params.provider ?? "tbank"
  const tracksCount = order.tracksCount

  const email = order.userEmail?.trim().toLowerCase()
  const result = await withTransaction(async (client) => {
    if (!order.userId && email) await lockCabinetRegistration(client, email)
    const [current] = await clientQuery<{
      status: string; user_id: string | null; user_email: string | null; tracks_count: number; total_amount: string
    }>(client, `SELECT status, user_id, user_email, tracks_count, total_amount
      FROM orders WHERE id = ? AND order_type = 'fix_pack' FOR UPDATE`, [orderId])
    if (!current) throw new Error("Заказ Fix не найден")
    if (current.status === "paid") return null
    const [user] = await clientQuery<{ id: string; subscription_name: string | null; is_disabled: boolean }>(
      client, "SELECT id, subscription_name, is_disabled FROM cabinet_users WHERE LOWER(email) = ? FOR UPDATE",
      [email]
    )
    const review = !email || !isValidFixPackTracksCount(tracksCount) ||
      current.user_email?.trim().toLowerCase() !== email || current.tracks_count !== tracksCount ||
      !(Number(amount) > 0) || Number(amount) !== Number(current.total_amount) ||
      (current.user_id && current.user_id !== user?.id) || user?.is_disabled ||
      (user?.subscription_name && user.subscription_name !== "Fix")
    const state = review ? "review" : user ? "granted" : "pending_registration"
    if (review) {
      await clientExecute(client,
        "UPDATE wallet_order_fulfillments SET state = 'review', updated_at = NOW() WHERE order_id = ?",
        [orderId])
    } else if (user) {
      await grantFixCredits(client, user.id, tracksCount)
    } else {
      await clientExecute(client,
        `INSERT INTO pending_fix_credits (email, tracks_count, order_id, created_at)
         SELECT ?::text, ?::integer, ?::text, NOW()
         WHERE NOT EXISTS (SELECT 1 FROM pending_fix_credits WHERE order_id = ?)`,
        [email, tracksCount, orderId, orderId])
    }
    await clientExecute(client,
      `UPDATE orders SET status = 'paid', paid_at = ?, payment_id = ?,
       user_id = COALESCE(user_id, ?), fix_fulfillment_state = ? WHERE id = ?`,
      [paidAt, paymentId, review ? null : user?.id ?? null, state, orderId])
    return { user, state }
  })
  if (!result) return
  if (result.state === "review") {
    console.error("[fulfill-fix-pack-order] payment requires review", { orderId })
    return
  }

  const { user } = result
  if (user) {
    const { tryNotifyPaymentSuccess } = await import("@/lib/cabinet-notifications")
    await tryNotifyPaymentSuccess({
      userKey: user.id,
      orderId,
      orderType: "fix_pack",
      amountRub: amount,
    })
  } else {
    if (isEmailConfigured()) {
      try {
        const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru").replace(/\/$/, "")
        const registerLink = `${baseUrl}/cabinet?tab=register&email=${encodeURIComponent(email)}`
        const mailResult = await sendFixPackRegistrationEmail(email, registerLink, tracksCount)
        if (!mailResult.ok) {
          console.error("[fulfill-fix-pack-order] Registration email failed", {
            orderId,
            email,
            error: mailResult.error,
          })
        }
      } catch (err) {
        console.error("[fulfill-fix-pack-order] Registration email error", err)
      }
    }
  }

  try {
    const title = user
      ? "Выполнена оплата пакета треков Fix"
      : "Оплата пакета Fix (пользователь ещё не зарегистрирован)"

    if (isStaffNotificationConfigured()) {
      await notifyStaffInBackground({
        telegramMessage: [
          `<b>${title}</b> (${provider})`,
          "",
          `<b>Email:</b> ${escapeHtml(email)}`,
          `<b>Количество треков:</b> ${tracksCount}`,
          `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
          `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
          `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
          "",
          "#оплата #fix #кабинет",
        ].join("\n"),
        emailSubject: `[Parallax] Оплата Fix-пакета: ${email}`,
        logContext: `payments/${provider}/webhook fix_pack`,
      })
    }
  } catch (err) {
    console.error("[fulfill-fix-pack-order] Notification error", err)
  }
}

/** При регистрации: начислить отложенные кредиты и paid fix_pack заказы. */
export async function applyFixPackCreditsOnRegister(
  userId: string,
  email: string,
  paidFixPackOrders: OrderFixPack[],
  registrationClient?: PoolClient
): Promise<void> {
  const apply = async (client: PoolClient) => {
    const eligible = paidFixPackOrders.map((o) => o.id)
    const rows = await clientQuery<{ id: string; count: number }>(client,
      `SELECT o.id, COALESCE(NULLIF(o.tracks_count, 0), (
           SELECT MAX(p.tracks_count) FROM pending_fix_credits p
           WHERE p.order_id = o.id AND LOWER(p.email) = LOWER(o.user_email)
         )) AS count
       FROM orders o WHERE o.status = 'paid' AND o.order_type = 'fix_pack'
         AND LOWER(o.user_email) = LOWER(?) AND o.user_id IS NULL
         AND o.id = ANY(?::text[])
         AND (o.fix_fulfillment_state = 'pending_registration' OR o.fix_fulfillment_state IS NULL)
       ORDER BY o.id FOR UPDATE`, [email.trim(), eligible])
    if (!rows.length) return
    const [user] = await clientQuery<{ subscription_name: string | null; is_disabled: boolean }>(
      client, "SELECT subscription_name, is_disabled FROM cabinet_users WHERE id = ? AND LOWER(email) = LOWER(?) FOR UPDATE",
      [userId, email.trim()])
    const canGrant = user && !user.is_disabled && (!user.subscription_name || user.subscription_name === "Fix")
    let total = 0
    for (const row of rows) {
      const grant = canGrant && isValidFixPackTracksCount(row.count)
      if (grant) total += row.count
      await clientExecute(client,
        "UPDATE orders SET fix_fulfillment_state = ?, user_id = ? WHERE id = ?",
        [grant ? "granted" : "review", userId, row.id])
      if (grant) await clientExecute(client,
        "DELETE FROM pending_fix_credits WHERE order_id = ? AND LOWER(email) = LOWER(?)",
        [row.id, email.trim()])
    }
    if (total) await grantFixCredits(client, userId, total)
  }
  return registrationClient ? apply(registrationClient) : withTransaction(apply)
}
