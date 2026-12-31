import crypto from "crypto"
import type { PlanId } from "@/lib/plan-pricing"
import { planIdToSubscriptionName } from "@/lib/plan-pricing"
import {
  chargeTbankRecurrentPayment,
  initTbankPayment,
  initTbankRecurrentChildPayment,
  rublesToKopecks,
} from "@/lib/tbank-acquiring"
import { buildTbankTestReceipt, shouldSendTbankReceipt } from "@/lib/tbank-receipt"
import { assertTbankConfigured } from "./tbank-cabinet-payment"
import { isTbankAutopayAllowed, subscriptionReturnUrls, TBANK_AUTOPAY_DISABLED } from "./tbank-urls"
import { updateOrderStatus } from "@/lib/orders"
import { execute } from "@/lib/database"
import { recordPaymentSignal } from "@/lib/monitoring/payment-signal"

/** Стабильный CustomerKey для привязки карты (рекурренты Т‑Банк). */
export function tbankCustomerKeyFromEmail(email: string): string {
  return crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 64)
}

export function buildSubscriptionTbankReceipt(params: {
  customerEmail: string
  planId: PlanId
  period: "month" | "year"
  periodsCount: number
  totalAmount: string
}) {
  const name = planIdToSubscriptionName(params.planId)
  const periodLabel = params.period === "month" ? "мес." : "год"
  const itemName = `Подписка ${name}, ${periodLabel} × ${params.periodsCount}`
  const amountKopecks = rublesToKopecks(params.totalAmount)
  return buildTbankTestReceipt({
    email: params.customerEmail,
    amountKopecks,
    itemName,
  })
}

export type CreateTbankSubscriptionPaymentParams = {
  orderId: string
  totalAmount: string
  description: string
  customerEmail: string
  planId: PlanId
  period: "month" | "year"
  periodsCount: number
  enableRecurrent?: boolean
  logPrefix?: string
}

export async function createTbankSubscriptionPayment(
  params: CreateTbankSubscriptionPaymentParams
): Promise<
  | { ok: true; confirmationUrl: string; paymentId: string }
  | { ok: false; error: string; details?: unknown }
> {
  if (!assertTbankConfigured().ok) {
    return { ok: false, error: "Оплата временно недоступна" }
  }

  const amountKopecks = rublesToKopecks(params.totalAmount)
  if (amountKopecks <= 0) {
    return { ok: false, error: "Некорректная сумма заказа" }
  }

  const customerKey = tbankCustomerKeyFromEmail(params.customerEmail)
  const { successUrl, failUrl } = subscriptionReturnUrls(params.orderId)
  const saveRecurrent = params.enableRecurrent === true

  const receipt =
    shouldSendTbankReceipt() ?
      buildSubscriptionTbankReceipt({
        customerEmail: params.customerEmail,
        planId: params.planId,
        period: params.period,
        periodsCount: params.periodsCount,
        totalAmount: params.totalAmount,
      })
    : undefined

  const pay = await initTbankPayment({
    amountKopecks,
    orderId: params.orderId,
    description: params.description.slice(0, 140),
    successUrl,
    failUrl,
    receipt,
    recurrent: saveRecurrent,
    customerKey,
    operationInitiatorType: saveRecurrent ? "1" : undefined,
    data: {
      orderId: params.orderId,
      orderType: "subscription",
      planId: params.planId,
      period: params.period,
      periodsCount: String(params.periodsCount),
      email: params.customerEmail,
      recurring: "false",
    },
  })

  if (!pay.ok) {
    await recordPaymentSignal(params.orderId, "failed")
    console.error(`[${params.logPrefix ?? "tbank-subscription"}] Init error:`, pay.body)
    return {
      ok: false,
      error: pay.message || "Не удалось создать платёж",
      details: pay.body,
    }
  }

  await updateOrderStatus(params.orderId, "pending", { paymentId: pay.paymentId })

  return { ok: true, confirmationUrl: pay.paymentUrl, paymentId: pay.paymentId }
}

export async function createTbankSubscriptionRenewal(params: {
  orderId: string
  dueAt: string
  totalAmount: string
  description: string
  customerEmail: string
  planId: PlanId
  period: "month" | "year"
  periodsCount: number
  rebillId: string
  telegram?: string
}): Promise<{ ok: true; paymentId: string } | { ok: false; error: string; details?: unknown }> {
  if (!isTbankAutopayAllowed()) return { ok: false, error: TBANK_AUTOPAY_DISABLED }
  if (!assertTbankConfigured().ok) {
    return { ok: false, error: "T-Bank not configured" }
  }

  const amountKopecks = rublesToKopecks(params.totalAmount)
  if (amountKopecks <= 0) {
    return { ok: false, error: "Invalid amount" }
  }

  const customerKey = tbankCustomerKeyFromEmail(params.customerEmail)
  const { successUrl, failUrl } = subscriptionReturnUrls(params.orderId)

  const receipt =
    shouldSendTbankReceipt() ?
      buildSubscriptionTbankReceipt({
        customerEmail: params.customerEmail,
        planId: params.planId,
        period: params.period,
        periodsCount: params.periodsCount,
        totalAmount: params.totalAmount,
      })
    : undefined

  const childInit = await initTbankRecurrentChildPayment({
    amountKopecks,
    orderId: params.orderId,
    description: params.description.slice(0, 140),
    customerKey,
    successUrl,
    failUrl,
    receipt,
    data: {
      orderId: params.orderId,
      orderType: "subscription",
      planId: params.planId,
      period: params.period,
      periodsCount: String(params.periodsCount),
      email: params.customerEmail,
      telegram: params.telegram ?? "",
      recurring: "true",
    },
  })

  if (!childInit.ok) {
    await recordPaymentSignal(params.orderId, "failed")
    return {
      ok: false,
      error: childInit.message || "Init failed",
      details: childInit.body,
    }
  }

  const claimed = await claimRenewalCharge(
    params.orderId, childInit.paymentId, params.totalAmount, params.rebillId, params.dueAt
  )
  if (!claimed) return { ok: false, error: "Заказ изменился или уже обрабатывается" }

  const charge = await chargeTbankRecurrentPayment({
    paymentId: childInit.paymentId,
    rebillId: params.rebillId,
  })

  if (!charge.ok) {
    await recordPaymentSignal(params.orderId, "failed")
    return {
      ok: false,
      error: charge.message || "Charge failed",
      details: charge.body,
    }
  }

  return { ok: true, paymentId: childInit.paymentId }
}

// После Init повторно проверяем слот и график. Старый кабинет без привязки
// может получить первый слот только если с момента резерва не появился другой.
export async function claimRenewalCharge(
  orderId: string, paymentId: string, totalAmount: string, rebillId: string, dueAt: string
): Promise<boolean> {
  if (!isTbankAutopayAllowed()) return false
  const claimed = await execute(
    `WITH active AS (
       SELECT * FROM cabinet_users WHERE id = (SELECT user_id FROM orders WHERE id = ?) FOR UPDATE
     ), slots AS (
       SELECT s.id, s.subscription_name, s.subscription_expires_at
       FROM cabinet_user_artist_subscriptions s JOIN active u ON u.id = s.user_id
       ORDER BY s.created_at, s.id FOR UPDATE OF s
     )
     UPDATE orders o SET payment_id = ?
     FROM active u
     WHERE o.id = ? AND o.status = 'pending' AND o.payment_id IS NULL
       AND o.order_type = 'subscription' AND o.is_recurring_renewal
       AND o.subscription_fulfillment_started_at IS NULL
       AND o.total_amount = ? AND o.user_id = u.id AND u.autopay_enabled AND NOT u.is_disabled
       AND u.tbank_rebill_id = ? AND TRIM(u.tbank_rebill_id) <> ''
       AND LOWER(u.subscription_name) = o.plan_id
       AND u.autopay_plan_id = o.plan_id AND u.autopay_period = o.period
       AND u.autopay_periods_count = o.periods_count
       AND (
         (o.service_details_json IS NULL AND u.primary_artist_slot_id IS NULL AND NOT EXISTS (SELECT 1 FROM slots))
         OR o.service_details_json::jsonb->>'slotId' = (
           SELECT MIN(s.id) FROM slots s
           WHERE (u.primary_artist_slot_id IS NULL OR s.id = u.primary_artist_slot_id)
             AND s.subscription_name = u.subscription_name
             AND date_trunc('milliseconds', s.subscription_expires_at) = date_trunc('milliseconds', u.autopay_next_charge_at)
           HAVING COUNT(*) = 1
         )
       )
       AND date_trunc('milliseconds', u.autopay_next_charge_at) = ?::timestamptz
       AND u.autopay_next_charge_at <= NOW()
       AND (u.autopay_next_charge_at AT TIME ZONE 'Europe/Moscow')::date = o.renewal_due_day`,
    [orderId, paymentId, orderId, totalAmount, rebillId, dueAt]
  )
  return claimed === 1
}
