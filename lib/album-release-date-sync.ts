import type { PoolClient } from "pg"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { clientExecute, clientQuery, queryOne, withTransaction } from "@/lib/database"
import { RELEASE_DATE_OCCUPIED_MESSAGE, toReleaseDateYyyyMmDd } from "@/lib/release-date-validation"
import { findUserReleaseOccupyingDate, type Release } from "@/lib/releases"
import { rowToTrack, updateLockedTrack, type Track, type TrackRow } from "@/lib/tracks"

export class ReleaseDateConflict extends Error {
  constructor(message = "Данные релиза изменились. Обновите карточку и проверьте дату.") {
    super(message)
  }
}

export type AdminDateEdit = {
  track: Track
  patch: Partial<Omit<Track, "id" | "createdAt" | "fixPackCreditsCharged">>
  date: string | null
  expectedDate?: string | null
}

export async function setAlbumDate(client: PoolClient, id: string, owner: string, date: string | null) {
  const changed = await clientExecute(client,
    `UPDATE albums SET release_date = ?, updated_at = NOW()
     WHERE id = ? AND LOWER(user_id) = LOWER(?)`, [date, id, owner])
  if (changed !== 1) throw new ReleaseDateConflict()
}

/** Владелец и связанный релиз уже заблокированы. Старые треки могут иметь только album_id. */
export async function prepareAdminDateEdit(client: PoolClient, edit: AdminDateEdit, release?: Release) {
  const { track, patch, date, expectedDate } = edit
  const owner = (release?.userId ?? track.userId).toLowerCase()
  const albumId = release?.albumId ?? track.albumId
  if (track.userId.toLowerCase() !== owner || (patch.userId ?? track.userId).toLowerCase() !== owner ||
      (Object.hasOwn(patch, "albumId") && patch.albumId !== track.albumId) ||
      (track.albumId && track.albumId !== albumId)) {
    throw new ReleaseDateConflict("Проверьте владельца и состав альбома перед переносом даты.")
  }
  if (albumId) {
    const other = await queryOne(
      "SELECT 1 FROM releases WHERE album_id = ? AND id IS DISTINCT FROM ?::text LIMIT 1",
      [albumId, release?.id ?? null], client)
    if (other) throw new ReleaseDateConflict("Альбом связан с другим релизом. Проверьте состав альбома.")
    // Как в старом загрузчике, блокируем альбом перед его треками.
    await setAlbumDate(client, albumId, owner, date)
  }
  const rows = await clientQuery<TrackRow>(client,
    `SELECT * FROM tracks WHERE id = ? OR release_id = ? OR album_id = ?
     ORDER BY track_order, created_at, id FOR UPDATE`,
    [track.id, release?.id ?? null, albumId ?? null])
  const tracks = rows.map(rowToTrack)
  const current = tracks.find(t => t.id === track.id)
  if (!current || current.albumId !== track.albumId || current.releaseId !== track.releaseId ||
      (expectedDate !== undefined && toReleaseDateYyyyMmDd(current.releaseDate) !== expectedDate) ||
      tracks.some(t => t.userId.toLowerCase() !== owner || (t.releaseId && t.releaseId !== release?.id) ||
        (t.albumId && t.albumId !== albumId))) {
    throw new ReleaseDateConflict()
  }
  const artist = release?.artistName ?? patch.artistName ?? current.artistName
  if (date && await findUserReleaseOccupyingDate(owner, date, release?.id, artist, client)) {
    throw new ReleaseDateConflict(RELEASE_DATE_OCCUPIED_MESSAGE)
  }
  return tracks
}

/** Для загрузок без записи в releases дату хранит сам трек или альбом. */
export async function updateLegacyTrackDate(edit: AdminDateEdit) {
  return withTransaction(async client => {
    const refundOwner = await getCabinetUserByEmail(edit.track.userId, { includeDisabled: true, lockIn: client })
    const tracks = await prepareAdminDateEdit(client, edit)
    let updated: Track | null = null
    for (const track of tracks) {
      const patch = track.id === edit.track.id ? edit.patch : {}
      const next = await updateLockedTrack(client, track, { ...patch, releaseDate: edit.date ?? undefined }, { refundOwner })
      if (!next) throw new ReleaseDateConflict()
      if (track.id === edit.track.id) updated = next
    }
    return updated
  })
}

/**
 * Прописывает одну дату релиза альбому и всем его трекам.
 */
export async function applySharedAlbumReleaseDate(args: {
  albumId: string
  releaseDate: string
}): Promise<{ releaseDate: string; trackIds: string[] }> {
  const albumId = args.albumId.trim()
  const releaseDate = args.releaseDate.trim()
  if (!albumId || !releaseDate) {
    throw new Error("albumId и releaseDate обязательны")
  }

  return withTransaction(async client => {
    const album = await queryOne<{ user_id: string }>("SELECT user_id FROM albums WHERE id = ? FOR UPDATE", [albumId], client)
    if (!album) throw new Error("Альбом не найден")
    await setAlbumDate(client, albumId, album.user_id, releaseDate)
    const tracks = await clientQuery<{ id: string }>(client,
      `UPDATE tracks SET release_date = ?, updated_at = NOW() WHERE album_id = ? RETURNING id`,
      [releaseDate, albumId])
    return { releaseDate, trackIds: tracks.map(track => track.id) }
  })
}
