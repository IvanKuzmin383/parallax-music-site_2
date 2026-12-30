import {
  cabinetUserHasAutopayBinding,
  listCabinetUsersWithActiveAutopay,
  touchAutopayReminderSent,
} from "@/lib/cabinet-users"
import { calculateTotalAmount, isPlanId, normalizePeriodsCount, planIdToSubscriptionName } from "@/lib/plan-pricing"
import { claimRecurringSubscriptionOrder } from "@/lib/orders"
import { assertTbankConfigured } from "@/lib/tbank-cabinet-payment"
import { isTbankAutopayAllowed, TBANK_AUTOPAY_DISABLED } from "@/lib/tbank-urls"
import { createTbankSubscriptionRenewal } from "@/lib/tbank-subscription"
import { subscriptionBillingAction } from "@/lib/subscription-notification-config"
import { isEmailConfigured, sendAutopayReminderEmail } from "@/lib/email"

export type SubscriptionBillingRunResult = {
  ok: boolean
  error?: string
  usersConsidered: number
  remindersSent: number
  remindersQueued: number
  chargesInitiated: number
  errors?: string[]
}

export function subscriptionBillingBlock(): SubscriptionBillingRunResult | null {
  if (isTbankAutopayAllowed()) return null
  return {
    ok: false, error: TBANK_AUTOPAY_DISABLED, errors: [TBANK_AUTOPAY_DISABLED],
    usersConsidered: 0, remindersSent: 0, remindersQueued: 0, chargesInitiated: 0,
  }
}

export async function runSubscriptionBilling(): Promise<SubscriptionBillingRunResult> {
  const blocked = subscriptionBillingBlock()
  if (blocked) return blocked
  const users = await listCabinetUsersWithActiveAutopay()
  let remindersSent = 0
  let remindersQueued = 0
  let chargesInitiated = 0
  const errors: string[] = []

  for (const u of users) {
    if (!u.autopayNextChargeAt || !u.tbankRebillId) continue
    if (!u.autopayPlanId || !u.autopayPeriod || u.autopayPeriodsCount == null || !cabinetUserHasAutopayBinding(u)) {
      continue
    }
    if (!isPlanId(u.autopayPlanId)) continue

    const planId = u.autopayPlanId
    const period = u.autopayPeriod
    const periodsCount = u.autopayPeriodsCount
    const due = new Date(u.autopayNextChargeAt)
    const lastReminder = u.autopayLastReminderSentAt ? new Date(u.autopayLastReminderSentAt) : null
    const action = subscriptionBillingAction(due, lastReminder, new Date())
    if (action === "wait") continue
    const dueAt = due.toISOString()

    try {
      if ((period !== "month" && period !== "year") || normalizePeriodsCount(period, periodsCount) !== periodsCount) {
        errors.push(`${action} ${u.id}: проверьте период автопродления`)
        continue
      }

      const totalNumber = calculateTotalAmount(planId, period, periodsCount)
      if (!Number.isFinite(totalNumber) || totalNumber <= 0) continue
      const totalAmount = totalNumber.toFixed(2)
      const subscriptionName = planIdToSubscriptionName(planId)

      if (action === "remind") {
        if (!isEmailConfigured()) continue
        const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru").replace(/\/$/, "")
        const r = await sendAutopayReminderEmail({
          userId: u.id,
          due: dueAt,
          to: u.email,
          amountRub: totalAmount,
          planName: subscriptionName,
          profileUrl: `${baseUrl}/cabinet/subscription`,
        })
        if (r.skipped) continue
        if (r.ok) {
          if (r.queued) remindersQueued += 1
          else if (!r.duplicate) remindersSent += 1
          await touchAutopayReminderSent(u.id, dueAt)
        } else {
          errors.push(`reminder ${u.id}: ${r.error}`)
        }
        continue
      }

      if (!assertTbankConfigured().ok) {
        errors.push(`charge ${u.id}: проверьте настройки банка`)
        continue
      }

      const orderId = await claimRecurringSubscriptionOrder({
        userEmail: u.email,
        planId,
        period,
        periodsCount,
        totalAmount,
        userId: u.id,
        dueAt,
        rebillId: u.tbankRebillId,
      })
      if (!orderId) continue

      const periodLabel = period === "month" ? "мес" : "год"
      const description = `Подписка ${subscriptionName}, ${periodLabel} x ${periodsCount}, ${u.email} (автопродление)`

      const pay = await createTbankSubscriptionRenewal({
        orderId,
        dueAt,
        totalAmount,
        description,
        customerEmail: u.email,
        planId,
        period,
        periodsCount,
        rebillId: u.tbankRebillId,
        telegram: u.telegram,
      })

      if (pay.ok) {
        chargesInitiated += 1
      } else {
        // Отсутствие подтверждения не доказывает отказ. Резерв остаётся до сверки.
        errors.push(`charge ${orderId}: требуется сверка с банком`)
      }
    } catch {
      errors.push(action === "remind"
        ? `reminder ${u.id}: ошибка постановки напоминания`
        : `charge ${u.id}: ошибка автопродления, требуется сверка`)
    }
  }

  return {
    ok: true,
    usersConsidered: users.length,
    remindersSent,
    remindersQueued,
    chargesInitiated,
    errors: errors.length ? errors : undefined,
  }
}
