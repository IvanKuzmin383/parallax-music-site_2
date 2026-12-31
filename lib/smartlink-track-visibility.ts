import type { Track } from "@/lib/tracks"

export const SMARTLINK_SLUG_REGEX = /^[a-zA-Z0-9_-]{6,20}$/

export const SMARTLINK_PROMO_TRACK_STATUSES = [
  "on_moderation",
  "sent_to_platforms",
  "approved_by_platforms",
] as const

/** Тариф владельца не влияет на смартлинк конкретного релиза. */
export function isReleaseSmartlinkEligible(status: string): boolean {
  return status === "released" ||
    (SMARTLINK_PROMO_TRACK_STATUSES as readonly string[]).includes(status)
}

export function isTrackSmartlinkPublic(
  track: Pick<Track, "coverPath" | "status" | "smartlinkPublic">,
): boolean {
  if (!track.coverPath?.trim()) return false
  if (track.status === "released") return true
  return track.smartlinkPublic === true && isReleaseSmartlinkEligible(track.status)
}
