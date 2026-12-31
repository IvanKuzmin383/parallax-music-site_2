import { randomUUID } from "node:crypto"
import path from "node:path"
import type { PoolClient } from "pg"
import { clientExecute, clientQuery, queryOne } from "./database"
import { withNewTrackFiles } from "./new-track-files"
import { getTrackById, removeUnreferencedMedia, rowToTrack, type Track, type TrackRow } from "./tracks"

type Parent = { id: string; user_id: string; cover_path: string }
type Group = { release?: Parent; album?: Parent; tracks: Track[] }

/** Сначала релиз, затем альбом и его треки. У старых загрузок нет release_id. */
export async function lockMediaGroup(
  client: PoolClient, userId: string, ids: { id?: string; releaseId?: string; albumId?: string },
): Promise<Group | null> {
  const owner = userId.toLowerCase()
  const release = ids.releaseId ? await queryOne<Parent & { album_id: string | null }>(
    "SELECT id, user_id, cover_path, album_id FROM releases WHERE id = ? FOR UPDATE", [ids.releaseId], client,
  ) : undefined
  if (ids.releaseId && (!release || release.user_id.toLowerCase() !== owner)) return null
  const albumId = release?.album_id ?? ids.albumId
  if (ids.albumId && ids.albumId !== albumId) return null
  const album = albumId ? await queryOne<Parent>(
    "SELECT id, user_id, cover_path FROM albums WHERE id = ? FOR UPDATE", [albumId], client,
  ) : undefined
  if (albumId && (!album || album.user_id.toLowerCase() !== owner || await queryOne(
    "SELECT 1 FROM releases WHERE album_id = ? AND id IS DISTINCT FROM ?::text LIMIT 1",
    [albumId, ids.releaseId ?? null], client,
  ))) return null
  const rows = await clientQuery<TrackRow>(client,
    `SELECT * FROM tracks WHERE id = ? OR release_id = ? OR album_id = ?
     ORDER BY track_order, created_at, id FOR UPDATE`,
    [ids.id ?? null, ids.releaseId ?? null, albumId ?? null])
  const tracks = rows.map(rowToTrack)
  if (!tracks.length || tracks.some(t => t.userId.toLowerCase() !== owner ||
    (t.releaseId && t.releaseId !== ids.releaseId) || (t.albumId && t.albumId !== albumId))) return null
  if (ids.id) {
    const current = tracks.find(t => t.id === ids.id)
    if (!current || current.albumId !== ids.albumId || current.releaseId !== ids.releaseId) return null
  }
  return { release: release ?? undefined, album: album ?? undefined, tracks }
}

/** Меняем только обложку, сохраняя адреса смартлинков, статусы и оплаты. */
export async function setLockedCover(client: PoolClient, group: Group, file: string) {
  const error = "Не удалось обновить обложку у всех участников релиза"
  if (group.release && await clientExecute(client,
    "UPDATE releases SET cover_path = ?, updated_at = NOW() WHERE id = ?", [file, group.release.id]) !== 1) {
    throw new Error(error)
  }
  if (group.album && await clientExecute(client,
    "UPDATE albums SET cover_path = ?, updated_at = NOW() WHERE id = ?", [file, group.album.id]) !== 1) {
    throw new Error(error)
  }
  const count = await clientExecute(client,
    "UPDATE tracks SET cover_path = ?, needs_ai_cover = FALSE, updated_at = NOW() WHERE id = ANY(?::text[])",
    [file, group.tracks.map(t => t.id)])
  if (count !== group.tracks.length) throw new Error(error)
}

export async function replaceAdminCover(track: Track, source: string, dir: string, ext: "jpg" | "png") {
  const destination = path.join(dir, randomUUID() + "." + ext)
  const result = await withNewTrackFiles(track.id, [{ source, destination }], async client => {
    const group = await lockMediaGroup(client, track.userId, track)
    if (!group || group.tracks.find(t => t.id === track.id)?.coverPath !== track.coverPath) {
      return { ok: false } as const
    }
    await setLockedCover(client, group, destination)
    const updated = await getTrackById(track.id, client)
    if (!updated || updated.coverPath !== destination) throw new Error("Не удалось обновить трек")
    const old = [group.album?.cover_path, group.release?.cover_path, ...group.tracks.map(t => t.coverPath)]
    return { ok: true, track: updated, old } as const
  })
  if (!result.ok) return null
  // Только собственные файлы каталога covers, после COMMIT и проверки прочих ссылок.
  for (const file of new Set(result.old)) {
    if (file && path.isAbsolute(file) && path.dirname(file) === path.resolve(dir)) {
      await removeUnreferencedMedia(file, track.id)
    }
  }
  return result.track
}
