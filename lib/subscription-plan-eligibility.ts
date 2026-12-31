import { normalizeArtistForPolicy } from "@/lib/artist-name-normalize"
import type { PlanId } from "@/lib/plan-pricing"
import { planIdToSubscriptionName } from "@/lib/plan-pricing"
import { getTrackLimit } from "@/lib/subscription-plans"

/** Доработка сохраняет занятое место. До отправки черновик его не занимает. */
export function isTrackCountedForPlanEligibility(track: {
  status?: string | null
}): boolean {
  const status = (track.status || "").trim()
  return status !== "draft" && status !== "awaiting_payment" && status !== "rejected" && status !== "postponed"
}

export function countTracksForPlanEligibility(
  tracks: Array<{ status?: string | null }>
): number {
  return tracks.filter(isTrackCountedForPlanEligibility).length
}

export function countArtistsForPlanEligibility(
  tracks: Array<{ status?: string | null; artistName?: string | null }>
): number {
  const names = new Set<string>()
  for (const track of tracks) {
    if (!isTrackCountedForPlanEligibility(track)) continue
    const norm = normalizeArtistForPolicy(track.artistName ?? "")
    if (norm) names.add(norm)
  }
  return names.size
}

/**
 * Запрет покупки Start/Medium/Pro по уже загруженным трекам/артистам.
 * Label без ограничений. Fix оформляется отдельным пакетом.
 * extra_slot не проверяется здесь.
 */
export function getSubscriptionPlanPurchaseBlockReason(
  planId: PlanId,
  tracks: Array<{ status?: string | null; artistName?: string | null }>,
  selectedSlot?: { artistName: string | null; subscriptionName: string }
): string | null {
  if (planId === "label") return null

  // В кабинете с несколькими слотами чужие релизы не занимают места этого артиста.
  // При переходе с Label проверяем весь каталог, как и для единственной подписки.
  const perArtist = selectedSlot && selectedSlot.subscriptionName !== "Label"
  const artist = normalizeArtistForPolicy(selectedSlot?.artistName ?? "")
  const eligible = perArtist
    ? tracks.filter(track => artist && normalizeArtistForPolicy(track.artistName ?? "") === artist)
    : tracks
  const trackCount = countTracksForPlanEligibility(eligible)
  const artistCount = countArtistsForPlanEligibility(eligible)
  const planName = planIdToSubscriptionName(planId)
  const trackLimit = getTrackLimit(planName)

  if (planId === "start" || planId === "medium") {
    if (trackLimit == null) return null
    if (trackCount > trackLimit) {
      return (
        `Тариф ${planName} - до ${trackLimit} треков. Сейчас ${perArtist ? "у артиста" : "в кабинете"} ${trackCount}` +
        ` (черновики, отклонённые и отложенные не считаются). Выберите тариф с большим лимитом, Label или Fix.`
      )
    }
    return null
  }

  if (planId === "pro" && artistCount > 1) {
    return (
      `Тариф Pro - один артист. Сейчас в кабинете ${artistCount} артиста/ов` +
      ` (по действующим трекам). Для нескольких артистов выберите Label.`
    )
  }

  return null
}
