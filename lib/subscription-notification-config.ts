import { getLatestMoscowDisableDateYmdBeforeCharge } from "./business-days-ru"
import { formatMoscowDateString } from "./moscow-time"
import { hasRussianCalendarTransfers } from "./russian-holidays"

/** Оставляем два запуска суточного планировщика и весь рекомендованный день на отключение. */
export function autopayReminderWindow(due: Date) {
  if (!Number.isFinite(due.getTime())) return null
  const disableDeadlineYmd = getLatestMoscowDisableDateYmdBeforeCharge(due)
  if (!disableDeadlineYmd) return null
  const closesAt = Date.parse(disableDeadlineYmd + "T00:00:00+03:00")
  const provisional = !hasRussianCalendarTransfers(Number(disableDeadlineYmd.slice(0, 4))) ||
    !hasRussianCalendarTransfers(Number(formatMoscowDateString(due).slice(0, 4)))
  return { disableDeadlineYmd, provisional, opensAt: closesAt - 2 * 86_400_000, closesAt }
}

export function subscriptionBillingAction(
  due: Date,
  lastReminder: Date | null,
  now: Date
): "wait" | "remind" | "charge" {
  if (!Number.isFinite(due.getTime())) return "wait"
  if (now >= due) return "charge"

  const window = autopayReminderWindow(due)
  if (!window || now.getTime() < window.opensAt || now.getTime() >= window.closesAt) return "wait"
  if (lastReminder && lastReminder.getTime() >= window.opensAt) return "wait"
  return "remind"
}
