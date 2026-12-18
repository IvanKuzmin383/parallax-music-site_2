import type { Track } from "@/lib/tracks"

export const SMARTLINK_SLUG_REGEX = /^[a-zA-Z0-9_-]{6,20}$/

export const SMARTLINK_PROMO_TRACK_STATUSES = [
  "on_moderation",
  "sent_to_platforms",
  "approved_by_platforms",
] as const

export function isTrackSmartlinkPublic(
  track: Pick<Track, "coverPath" | "status" | "smartlinkPublic">,
): boolean {
  if (!track.coverPath?.trim()) return false
  if (track.status === "released") return true
  return track.smartlinkPublic === true &&
    (SMARTLINK_PROMO_TRACK_STATUSES as readonly string[]).includes(track.status)
}
