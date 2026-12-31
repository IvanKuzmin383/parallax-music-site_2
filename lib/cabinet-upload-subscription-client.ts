import { moscowCalendarDayStart } from "./moscow-time"

/** Сообщение при попытке загрузки без активного artist-slot / Fix. */
export const UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED =
  "Для загрузки треков необходима активная подписка."

/** Блок из-за тарифа/слотов (не профиль) - открываем paywall. */
export function isUploadSubscriptionPaywallReason(reason: string): boolean {
  const t = reason.trim().toLowerCase()
  if (!t) return true
  if (t.includes("профиль")) return false
  if (t.includes("подписк") || t.includes("тариф") || t.includes("слот")) return true
  return t === UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED.toLowerCase()
}

export function isArtistSubscriptionSlotActive(
  expiresAt: string | null | undefined,
  now = new Date()
): boolean {
  if (!expiresAt) return false
  // Слот действует до конца оплаченного дня по Москве на сервере и в браузере.
  return new Date(expiresAt) >= moscowCalendarDayStart(now)
}

/** Клиентская проверка по ответу GET /api/cabinet/user. */
export function getClientUploadSubscriptionBlockReason(user: {
  subscriptionName?: string | null
  artistSubscriptions?: Array<{ subscriptionExpiresAt?: string | null }>
} | null | undefined): string | null {
  if (!user) return UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED
  if (user.subscriptionName === "Fix") return null
  const slots = user.artistSubscriptions ?? []
  if (slots.some((s) => isArtistSubscriptionSlotActive(s.subscriptionExpiresAt))) {
    return null
  }
  return UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED
}
