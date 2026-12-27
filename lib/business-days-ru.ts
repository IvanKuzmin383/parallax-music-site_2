import { formatMoscowDateString, moscowCalendarDayStart } from "./moscow-time"
import { hasRussianCalendarTransfers, isRussianBusinessDayYmd } from "./russian-holidays"

export function isRussianBusinessDayMoscow(d: Date): boolean {
  return isRussianBusinessDayYmd(formatMoscowDateString(d))
}

/** С ноября заранее проверяем год, на который придутся январские списания. */
export function missingAutopayCalendarYear(now: Date): number | null {
  const [year, month] = formatMoscowDateString(now).split("-").map(Number)
  if (!hasRussianCalendarTransfers(year)) return year
  return month >= 11 && !hasRussianCalendarTransfers(year + 1) ? year + 1 : null
}

/**
 * Крайняя дата (календарный день по Москве, YYYY-MM-DD), до которой нужно отключить автоплатёж,
 * чтобы соблюсти "не позднее чем за 3 рабочих дня" до даты планового списания (оферта 5.5).
 */
export function getLatestMoscowDisableDateYmdBeforeCharge(chargeAt: Date): string | null {
  if (!Number.isFinite(chargeAt.getTime())) return null
  // Перебираем московские даты независимо от перевода часов в часовом поясе сервера.
  const d = moscowCalendarDayStart(chargeAt)
  let businessCounted = 0
  for (let i = 0; i < 400 && businessCounted < 3; i++) {
    d.setUTCDate(d.getUTCDate() - 1)
    if (isRussianBusinessDayMoscow(d)) {
      businessCounted += 1
      if (businessCounted === 3) {
        return formatMoscowDateString(d)
      }
    }
  }
  return null
}
