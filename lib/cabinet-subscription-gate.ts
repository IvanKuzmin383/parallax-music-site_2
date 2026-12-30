import { isSubscriptionActiveForUpload } from "@/lib/subscription-plans"
import { getClientUploadSubscriptionBlockReason } from "@/lib/cabinet-upload-subscription-client"

/** Истёкшая подписка (не Fix): блокируем только загрузку, остальной кабинет доступен. */
export function isCabinetSubscriptionExpiredForNavigation(user: {
  subscriptionName?: string
  subscriptionExpiresAt?: string
  artistSubscriptions?: Array<{ subscriptionExpiresAt?: string | null }>
} | null | undefined): boolean {
  if (!user?.subscriptionName || user.subscriptionName === "Fix") return false
  if (user.artistSubscriptions) return getClientUploadSubscriptionBlockReason(user) !== null
  return !isSubscriptionActiveForUpload({
    subscriptionName: user.subscriptionName,
    subscriptionExpiresAt: user.subscriptionExpiresAt,
  })
}

/**
 * Маршруты, доступные при истёкшей подписке.
 * Закрыта только загрузка трека/альбома; статистика, финансы, профиль, услуги - открыты.
 */
export function isCabinetPathAllowedWhenSubscriptionExpired(pathname: string): boolean {
  if (pathname === "/cabinet/upload" || pathname.startsWith("/cabinet/upload/")) {
    return false
  }
  return true
}
