import { subDays } from "date-fns"
import {
  cabinetUserHasAutopayBinding,
  listCabinetUsersWithActiveAutopay,
  touchAutopayReminderSent,
} from "@/lib/cabinet-users"
import { calculateTotalAmount, isPlanId, normalizePeriodsCount, planIdToSubscriptionName } from "@/lib/plan-pricing"
import { claimRecurringSubscriptionOrder } from "@/lib/orders"
import { assertTbankConfigured } from "@/lib/tbank-cabinet-payment"
import { createTbankSubscriptionRenewal } from "@/lib/tbank-subscription"
import { formatMoscowDateString, moscowCalendarDayStart } from "@/lib/moscow-time"
import { SUBSCRIPTION_REMINDER_DAYS_BEFORE_CHARGE } from "@/lib/subscription-notification-config"
import { isEmailConfigured, sendAutopayReminderEmail } from "@/lib/email"

type AutopayUser = {
  id: string
  email: string
  telegram?: string
  tbankRebillId?: string
  autopayPlanId?: string
  autopayPeriod?: "month" | "year"
  autopayPeriodsCount?: number
  autopayNextChargeAt?: string
  autopayLastReminderSentAt?: string
}

function shouldSendReminderToday(u: AutopayUser): boolean {
  if (!u.autopayNextChargeAt) return false
  const charge = new Date(u.autopayNextChargeAt)
  const chargeDay = moscowCalendarDayStart(charge)
  const reminderDay = subDays(chargeDay, SUBSCRIPTION_REMINDER_DAYS_BEFORE_CHARGE)
  if (formatMoscowDateString(reminderDay) !== formatMoscowDateString(new Date())) return false
  if (u.autopayLastReminderSentAt) {
    const sent = new Date(u.autopayLastReminderSentAt)
    if (formatMoscowDateString(sent) === formatMoscowDateString(new Date())) return false
  }
  return true
}

function shouldChargeDueOrOverdue(u: AutopayUser): boolean {
  if (!u.autopayNextChargeAt) return false
  const chargeDay = formatMoscowDateString(new Date(u.autopayNextChargeAt))
  const today = formatMoscowDateString(new Date())
  return chargeDay <= today
}

export type SubscriptionBillingRunResult = {
  ok: true
  usersConsidered: number
  remindersSent: number
  remindersQueued: number
  chargesInitiated: number
  errors?: string[]
}

export async function runSubscriptionBilling(): Promise<SubscriptionBillingRunResult> {
  const users = await listCabinetUsersWithActiveAutopay()
  let remindersSent = 0
  let remindersQueued = 0
  let chargesInitiated = 0
  const errors: string[] = []

  for (const u of users) {
    if (shouldSendReminderToday(u) && isEmailConfigured()) {
      const planId = u.autopayPlanId
      const period = u.autopayPeriod
      const periodsCount = u.autopayPeriodsCount
      if (planId && isPlanId(planId) && period && periodsCount) {
        const amount = calculateTotalAmount(planId, period, periodsCount)
        const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru").replace(/\/$/, "")
        const profileUrl = `${baseUrl}/cabinet/profile`
        const r = await sendAutopayReminderEmail({
          userId: u.id,
          due: new Date(u.autopayNextChargeAt!).toISOString(),
          to: u.email,
          amountRub: amount.toFixed(2),
          chargeDateLabel: u.autopayNextChargeAt ?
              new Date(u.autopayNextChargeAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })
            : "",
          planName: planIdToSubscriptionName(planId),
          profileUrl,
        })
        if (r.ok) {
          if (r.queued) remindersQueued += 1
          else if (!r.duplicate) remindersSent += 1
          await touchAutopayReminderSent(u.id, new Date().toISOString())
        } else {
          errors.push(`reminder ${u.id}: ${r.error}`)
        }
      }
    }

    if (!shouldChargeDueOrOverdue(u)) continue
    if (!u.autopayPlanId || !u.autopayPeriod || u.autopayPeriodsCount == null || !cabinetUserHasAutopayBinding(u)) {
      continue
    }
    if (!isPlanId(u.autopayPlanId)) continue

    const planId = u.autopayPlanId
    const period = u.autopayPeriod
    const periodsCount = u.autopayPeriodsCount

    try {
      if (!u.tbankRebillId || !u.autopayNextChargeAt) continue
      if (normalizePeriodsCount(period, periodsCount) !== periodsCount || !assertTbankConfigured().ok) {
        errors.push(`charge ${u.id}: проверьте параметры автопродления и настройки банка`)
        continue
      }

      const totalNumber = calculateTotalAmount(planId, period, periodsCount)
      if (!Number.isFinite(totalNumber) || totalNumber <= 0) continue
      const totalAmount = totalNumber.toFixed(2)

      const orderId = await claimRecurringSubscriptionOrder({
        userEmail: u.email,
        planId,
        period,
        periodsCount,
        totalAmount,
        userId: u.id,
        dueAt: u.autopayNextChargeAt,
        rebillId: u.tbankRebillId,
      })
      if (!orderId) continue

      const subscriptionName = planIdToSubscriptionName(planId)
      const periodLabel = period === "month" ? "мес" : "год"
      const description = `Подписка ${subscriptionName}, ${periodLabel} x ${periodsCount}, ${u.email} (автопродление)`

      const pay = await createTbankSubscriptionRenewal({
        orderId,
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
      errors.push(`charge ${u.id}: ошибка автопродления, требуется сверка`)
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
