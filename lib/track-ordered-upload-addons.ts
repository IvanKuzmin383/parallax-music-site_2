import { query } from "./database"
import { getTracksByReleaseId, type Track } from "./tracks"
import { getCabinetUserByEmail } from "./cabinet-users"
import { getReleaseById } from "./releases"
import { getReleasePricing } from "./release-pricing-server"
import type { UploadDraftPayload } from "./upload-drafts"
import type { UploadAddonBundleItem } from "./orders"
import { addonBundleItemsFromUploadDraftPayload } from "./upload-addon-pricing"

function norm(s: string): string {
  return s.trim().toLowerCase()
}

function mergeBundleItems(items: UploadAddonBundleItem[]): UploadAddonBundleItem[] {
  const byType = new Map<UploadAddonBundleItem["type"], number>()
  for (const it of items) {
    byType.set(it.type, Math.max(byType.get(it.type) ?? 0, it.quantity))
  }
  return [...byType.entries()].map(([type, quantity]) => ({ type, quantity }))
}

/**
 * Какие позиции оплаченного пакета допов из черновика относятся к конкретному треку
 * (альбом: обложка/вертикалка на релиз; мастеринг - по индексу в альбоме).
 */
export function uploadAddonBundleItemsApplyingToTrack(
  track: Pick<Track, "id" | "trackName" | "artistName" | "albumId">,
  payload: UploadDraftPayload,
  draftKind: "single" | "album",
  draftAlbumId: string | null | undefined
): UploadAddonBundleItem[] {
  if (draftKind === "album") {
    if (!track.albumId || !draftAlbumId || track.albumId !== draftAlbumId) return []
    const items: UploadAddonBundleItem[] = []
    const a = payload.addons
    if (a?.trackCover?.enabled) items.push({ type: "track_cover", quantity: 1 })
    if (a?.verticalVideo?.enabled) {
      items.push({ type: "vertical_video", quantity: Number(a.verticalVideo.videosCount ?? 0) })
    }
    if (a?.aiMastering?.enabled) {
      const n = Math.max(0, Number(a.aiMastering.tracksCount ?? 0))
      const albumTracks = Array.isArray(payload.albumTracks) ? payload.albumTracks : []
      const idx = albumTracks.findIndex((t) => norm(`${t.trackName ?? ""}`) === norm(track.trackName))
      if (idx >= 0 && idx < n) items.push({ type: "ai_mastering", quantity: 1 })
    }
    if (a?.yandexVideoshot?.enabled) items.push({ type: "yandex_videoshot", quantity: 1 })
    if (a?.yandexVideoshotCreation?.enabled) items.push({ type: "yandex_videoshot_creation", quantity: 1 })
    if (a?.spotifyVideoshot?.enabled) items.push({ type: "spotify_videoshot", quantity: 1 })
    if (a?.lyricsSync?.enabled) {
      const n = Math.max(1, Number(a.lyricsSync.tracksCount ?? 1))
      const albumTracks = Array.isArray(payload.albumTracks) ? payload.albumTracks : []
      const idx = albumTracks.findIndex((t) => norm(`${t.trackName ?? ""}`) === norm(track.trackName))
      if (idx >= 0 && idx < n) items.push({ type: "lyrics_sync", quantity: 1 })
      else if (albumTracks.length === 0) items.push({ type: "lyrics_sync", quantity: 1 })
    }
    return items
  }

  if (payload.sourceTrackId) {
    return payload.sourceTrackId === track.id ? addonBundleItemsFromUploadDraftPayload(payload) : []
  }
  if (norm(track.trackName) !== norm(`${payload.trackName ?? ""}`)) return []
  if (norm(track.artistName) !== norm(`${payload.artistName ?? ""}`)) return []
  return addonBundleItemsFromUploadDraftPayload(payload)
}

/**
 * Позиции из оплаченных заказов `upload_addon_bundle`, относящиеся к этому треку
 * (по `album_id` черновика или совпадению single-черновика с названием/артистом).
 */
export async function getPaidBundleAddonItemsForTrack(track: Track): Promise<UploadAddonBundleItem[]> {
  const user = track.userId.trim()
  if (track.releaseId) {
    // У одного релиза может быть несколько доплат. Модератор видит все оплаченные позиции.
    const release = await getReleaseById(track.releaseId)
    if (!release || norm(release.userId) !== norm(user)) return []
    const owner = await getCabinetUserByEmail(user, { includeDisabled: true })
    if (!owner) return []
    const verified = await getReleasePricing(release, owner.id, undefined, {})
    if (!verified.ok) return []
    const items = verified.snapshot.items
    if (release.kind === "single") return items
    const tracks = await getTracksByReleaseId(release.id)
    const index = tracks.findIndex(t => t.id === track.id)
    if (index < 0) return []
    return items.flatMap(item => {
      if (item.type !== "ai_mastering" && item.type !== "lyrics_sync") return [item]
      return index < item.quantity ? [{ ...item, quantity: 1 }] : []
    })
  }
  const rows = await query<{ kind: string; album_id: string | null; payload_json: string }>(
    `SELECT ud.kind, ud.album_id, COALESCE(o.upload_addon_bundle_payload_json, ud.payload_json) AS payload_json
     FROM orders o
     INNER JOIN upload_drafts ud ON ud.id = o.draft_id
     INNER JOIN cabinet_users u ON LOWER(u.email) = LOWER(ud.user_id)
       AND (u.id = o.user_id OR LOWER(u.email) = LOWER(o.user_id))
     WHERE o.order_type = 'upload_addon_bundle' AND o.status = 'paid'
       AND LOWER(TRIM(u.email)) = LOWER(TRIM(?))
       AND NOT EXISTS (SELECT 1 FROM wallet_order_fulfillments w WHERE w.order_id = o.id AND w.state <> 'completed')
     ORDER BY COALESCE(o.paid_at, o.created_at)::timestamptz DESC`,
    [user]
  )

  const collected: UploadAddonBundleItem[] = []

  for (const row of rows) {
    let payload: UploadDraftPayload
    try {
      payload = JSON.parse(row.payload_json) as UploadDraftPayload
    } catch {
      continue
    }
    const kind = row.kind === "album" ? "album" : "single"

    if (track.albumId) {
      if (row.album_id === track.albumId && kind === "album") {
        collected.push(
          ...uploadAddonBundleItemsApplyingToTrack(track, payload, "album", row.album_id)
        )
        break
      }
      continue
    }

    if (kind === "single" && !row.album_id) {
      const items = uploadAddonBundleItemsApplyingToTrack(track, payload, "single", null)
      if (items.length > 0) {
        collected.push(...items)
        break
      }
    }
  }

  return mergeBundleItems(collected)
}
