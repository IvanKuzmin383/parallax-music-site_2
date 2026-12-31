import { execute, queryOne } from "./database"
import type { Order } from "./orders"
import { rublesToKopecks } from "./tbank-acquiring"

export function bankId(value: unknown): string {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value)
  return typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value) ? value : ""
}

export function bankAmount(value: unknown): number | null {
  const amount = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value
  return typeof amount === "number" && Number.isSafeInteger(amount) && amount >= 0 ? amount : null
}

type PaymentEvent = {
  orderId: string
  paymentId: string
  status: string
  amountKopecks: number
  operationRef: string
}

type ReviewReason = "unknown_order" | "unbound_payment" | "payment_mismatch" | "amount_mismatch" |
  "refund" | "reversal" | "confirmation_after_refund" | "credit_delivery_interrupted"

/** Сумма из уведомления не является основанием для проводки. Повтор не открывает закрытую задачу. */
export async function registerPaymentReview(event: PaymentEvent, reason: ReviewReason) {
  await execute(
    `INSERT INTO tbank_payment_reviews (order_id, payment_id, bank_status, amount_kopecks, operation_ref, reason)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (order_id, payment_id, bank_status, amount_kopecks, operation_ref)
     DO UPDATE SET deliveries = tbank_payment_reviews.deliveries + 1, last_seen_at = NOW()`,
    [event.orderId, event.paymentId, event.status, event.amountKopecks, event.operationRef, reason],
  )
}

export async function matchTbankPayment(order: Order, event: PaymentEvent, refund: boolean) {
  if (!order.paymentId) return "unbound_payment"
  if (order.paymentId !== event.paymentId || order.paymentId.startsWith("wallet:") ||
      await queryOne("SELECT 1 FROM orders WHERE payment_id = ? AND id <> ? LIMIT 1", [event.paymentId, order.id])) {
    return "payment_mismatch"
  }
  const expected = /^\d+(?:\.\d{1,2})?$/.test(order.totalAmount) ? rublesToKopecks(order.totalAmount) : 0
  if (!Number.isSafeInteger(expected) || expected <= 0 ||
      (refund ? event.amountKopecks > expected : event.amountKopecks !== expected)) {
    return "amount_mismatch"
  }
  return null
}

/** Возврат мог прийти даже до записи PaymentId из Init. Ждём ручной сверки. */
export async function hasPriorRefundNotice(orderId: string, paymentId: string) {
  return Boolean(await queryOne(
    `SELECT 1 FROM tbank_payment_reviews
     WHERE order_id = ? AND payment_id = ? AND bank_status IN ('REFUNDED', 'PARTIAL_REFUNDED')
       AND reason IN ('refund', 'unbound_payment', 'unknown_order') LIMIT 1`,
    [orderId, paymentId],
  ))
}

/** У этих операций начисление и перевод заказа в paid выполняются отдельными запросами. */
export function needsCreditClaim(order: Order) {
  return ["tracks_topup", "tools_mastering_download", "tools_story_video_download",
    "tools_slowed_reverb_download", "tools_smartlink"].includes(order.orderType)
}

export async function claimTbankCredits(order: Order, paymentId: string) {
  return await execute(
    `UPDATE orders SET tbank_credits_started_at = NOW()
     WHERE id = ? AND payment_id = ? AND total_amount = ? AND order_type = ?
       AND status IN ('pending', 'failed') AND tbank_credits_started_at IS NULL`,
    [order.id, paymentId, order.totalAmount, order.orderType],
  ) === 1
}
