import { getCabinetAlbumLink, rowToAlbum, type AlbumRow } from "@/lib/albums"
import { query, queryOne } from "@/lib/database"
import { rowToRelease, type ReleaseRow } from "@/lib/releases"
import { rowToTrack, type Track, type TrackRow } from "@/lib/tracks"
import { toCabinetTracks } from "@/lib/cabinet-track-view"

/** Условие для tracks AS t. Владелец ограничивается во внешнем запросе. */
export const LEGACY_TRACK_CONDITION = `
  t.status <> 'draft'
  AND NOT EXISTS (
    SELECT 1 FROM releases r
    WHERE r.id = t.release_id AND LOWER(r.user_id) = LOWER(t.user_id)
  )
  AND NOT EXISTS (
    SELECT 1 FROM releases r
    WHERE r.album_id = t.album_id AND LOWER(r.user_id) = LOWER(t.user_id)
  )`

export async function getCabinetReleaseDetail(owner: string, id: string, includeLegacy: boolean) {
  const release = await queryOne<ReleaseRow>(
    "SELECT * FROM releases WHERE id = ? AND LOWER(user_id) = LOWER(?)",
    [id, owner],
  )
  if (release) {
    const rows = await query<TrackRow>(
      `SELECT * FROM tracks WHERE release_id = ? AND LOWER(user_id) = LOWER(?)
       ORDER BY track_order, created_at, id`,
      [id, owner],
    )
    const albumLink = includeLegacy && release.album_id
      ? await getCabinetAlbumLink(release.album_id, owner) : undefined
    return { release: rowToRelease(release), tracks: rows.map(rowToTrack), albumLink }
  }
  if (!includeLegacy) return null

  // В старом каталоге ID карточки равен ID альбома или отдельного сингла.
  const rows = await query<TrackRow>(
    `SELECT t.* FROM tracks t WHERE LOWER(t.user_id) = LOWER(?)
       AND (t.album_id = ? OR (NULLIF(t.album_id, '') IS NULL AND t.id = ?))
       AND ${LEGACY_TRACK_CONDITION}
     ORDER BY t.track_order, t.created_at, t.id`,
    [owner, id, id],
  )
  if (!rows.length) return null
  const album = rows[0].album_id
    ? await queryOne<AlbumRow>(
        "SELECT * FROM albums WHERE id = ? AND LOWER(user_id) = LOWER(?)",
        [id, owner],
      )
    : null
  // Сохраняем набор полей прежней загрузки старых треков через /api/cabinet/tracks.
  const tracks: Track[] = toCabinetTracks(rows.map(rowToTrack))
  const albumLink = album ? await getCabinetAlbumLink(album.id, owner) : undefined
  return { release: null, tracks, album: album ? rowToAlbum(album) : null, albumLink }
}
