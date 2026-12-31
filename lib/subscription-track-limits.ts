import { normalizeArtistForPolicy } from "@/lib/artist-name-normalize"
import { shouldDeductFixPackCreditsOnUpload } from "@/lib/fix-pricing-legacy"
import { getEffectiveTrackLimit, getTrackLimit } from "@/lib/subscription-plans"
import { isTrackCountedForPlanEligibility } from "@/lib/subscription-plan-eligibility"
import { isArtistSubscriptionSlotActive } from "@/lib/cabinet-upload-subscription-client"

type TrackLike = { artistName: string; status?: string }

const isCountedTrack = isTrackCountedForPlanEligibility

/** Минимальные поля слота артиста (без импорта server-only модулей). */
export type ArtistSubscriptionSlotLike = {
  subscriptionName: string
  subscriptionTrackLimit: number | null
  subscriptionExpiresAt: string | null
  artistName: string | null
}

type UserForLimit = {
  subscriptionName?: string
  subscriptionTrackLimit?: number
  purchasedTracksBalance?: number
  createdAt?: string
}

function isFixWalletUploadModel(user: UserForLimit): boolean {
  if (user.subscriptionName !== "Fix") return false
  return shouldDeductFixPackCreditsOnUpload({
    subscriptionName: "Fix",
    createdAt: user.createdAt,
  })
}

/** Оставшиеся слоты для загрузки (новый Fix: баланс кошелька, без повторного учёта уже загруженных). */
export function getFixRemainingUploadSlots(user: UserForLimit): number {
  if (user.subscriptionName !== "Fix") return 0
  const limit = getEffectiveTrackLimit(user)
  if (limit === null) return Number.MAX_SAFE_INTEGER
  return Math.max(0, limit)
}

export function subscriptionTrackLimitError(limit: number): string {
  return `Текущий тариф предусматривает не более ${limit} действующих треков. Чтобы загрузить больше, необходимо расширить подписку или оплатить дополнительные треки.`
}

export const isArtistSlotActive = isArtistSubscriptionSlotActive

export function filterActiveArtistSlots(
  slots: ArtistSubscriptionSlotLike[]
): ArtistSubscriptionSlotLike[] {
  return slots.filter((s) => isArtistSlotActive(s.subscriptionExpiresAt))
}

export function countTracksForArtist(tracks: TrackLike[], artistName: string): number {
  const norm = normalizeArtistForPolicy(artistName)
  if (!norm) return 0
  return tracks.filter((t) => isCountedTrack(t) && normalizeArtistForPolicy(t.artistName) === norm).length
}

function sumSlotLimits(
  slots: Pick<ArtistSubscriptionSlotLike, "subscriptionName" | "subscriptionTrackLimit">[]
): number | null {
  let total = 0
  for (const slot of slots) {
    const lim = getTrackLimit(slot.subscriptionName, slot.subscriptionTrackLimit)
    if (lim === null) return null
    total += lim
  }
  return total
}

/**
 * Лимит действующих треков конкретного исполнителя.
 * При нескольких оплаченных слотах Start/Medium/Pro каждый слот даёт свой лимит (3/6/∞).
 */
export function getEffectiveTrackLimitForArtist(
  user: UserForLimit,
  artistName: string,
  activeSlots: ArtistSubscriptionSlotLike[]
): number | null {
  if (!user.subscriptionName && activeSlots.length === 0) return 0

  if (user.subscriptionName === "Fix") {
    return getEffectiveTrackLimit(user)
  }

  if (activeSlots.some((s) => s.subscriptionName === "Label")) {
    return null
  }

  if (activeSlots.length === 0) {
    return getEffectiveTrackLimit(user)
  }

  const artistNorm = normalizeArtistForPolicy(artistName)
  if (!artistNorm) {
    const freeSlots = activeSlots.filter((s) => !s.artistName?.trim())
    if (freeSlots.length > 0) {
      return sumSlotLimits(freeSlots)
    }
    return 0
  }

  const matchingSlots = activeSlots.filter(
    (s) => s.artistName && normalizeArtistForPolicy(s.artistName) === artistNorm
  )
  if (matchingSlots.length > 0) {
    return sumSlotLimits(matchingSlots)
  }

  const freeSlots = activeSlots.filter((s) => !s.artistName?.trim())
  if (freeSlots.length > 0) {
    return getTrackLimit(freeSlots[0].subscriptionName, freeSlots[0].subscriptionTrackLimit)
  }

  return 0
}

export function isTrackUploadWithinLimit(
  user: UserForLimit,
  artistName: string,
  existingTracks: TrackLike[],
  activeSlots: ArtistSubscriptionSlotLike[],
  tracksToAdd = 1
): { allowed: boolean; limit: number | null } {
  const limit = getEffectiveTrackLimitForArtist(user, artistName, activeSlots)
  if (limit === 0) return { allowed: false, limit: 0 }
  if (limit === null) return { allowed: true, limit: null }

  if (isFixWalletUploadModel(user)) {
    return { allowed: tracksToAdd <= limit, limit }
  }

  const count =
    user.subscriptionName === "Fix"
      ? existingTracks.filter(isCountedTrack).length
      : countTracksForArtist(existingTracks, artistName)

  return { allowed: count + tracksToAdd <= limit, limit }
}

/** Можно ли загрузить хотя бы один трек (хотя бы один слот не исчерпан или есть свободный слот). */
export function canUserAddAnyTrack(
  user: UserForLimit,
  existingTracks: TrackLike[],
  activeSlots: ArtistSubscriptionSlotLike[]
): boolean {
  const countedTracks = existingTracks.filter(isCountedTrack)

  if (!user.subscriptionName) return false

  if (user.subscriptionName === "Fix") {
    if (isFixWalletUploadModel(user)) {
      return getFixRemainingUploadSlots(user) > 0
    }
    const limit = getEffectiveTrackLimit(user)
    if (limit === 0) return false
    if (limit === null) return true
    return countedTracks.length < limit
  }

  if (activeSlots.some((s) => s.subscriptionName === "Label")) {
    return true
  }

  if (activeSlots.length === 0) {
    const limit = getEffectiveTrackLimit(user)
    if (limit === 0) return false
    if (limit === null) return true
    return countedTracks.length < limit
  }

  for (const slot of activeSlots) {
    const artist = slot.artistName?.trim()
    const slotLimit = getTrackLimit(slot.subscriptionName, slot.subscriptionTrackLimit)
    if (!artist) {
      return true
    }
    if (slotLimit === null) return true
    if (countTracksForArtist(countedTracks, artist) < slotLimit) {
      return true
    }
  }

  return false
}

/** Лимит для текста диалога (типичный лимит одного слота). */
export function getRepresentativeTrackLimitForDialog(
  user: UserForLimit,
  activeSlots: ArtistSubscriptionSlotLike[]
): number | null {
  if (user.subscriptionName === "Fix") {
    return getEffectiveTrackLimit(user)
  }
  if (activeSlots.some((s) => s.subscriptionName === "Label")) {
    return null
  }
  if (activeSlots.length === 0) {
    return getEffectiveTrackLimit(user)
  }
  const limits = activeSlots
    .map((s) => getTrackLimit(s.subscriptionName, s.subscriptionTrackLimit))
    .filter((l): l is number => l !== null)
  if (limits.length === 0) return null
  return Math.min(...limits)
}
