import { nanoid } from "nanoid"
import type { PoolClient } from "pg"
import { queryOne } from "./database"
import type { Track } from "./tracks"

/** Только исторические импорты. Новые бесплатные страницы сохраняются на самом релизе. */
export async function findActiveImportId(track: Track, client?: PoolClient): Promise<string | null> {
  const row = await queryOne<{ id: string }>(
    `SELECT s.id FROM smartlinks s JOIN cabinet_users u ON u.id = s.user_id
     LEFT JOIN tracks t ON t.id = s.track_id AND LOWER(t.user_id) = LOWER(u.email)
     WHERE LOWER(u.email) = LOWER(?) AND s.status = 'active'
       AND (s.release_id IS NULL OR s.release_id = ?)
       AND (t.id = ? OR t.release_id = ? OR (t.release_id IS NULL AND t.album_id = ?)
            OR (s.track_id IS NULL AND s.release_id = ?))
     ORDER BY s.created_at, s.id LIMIT 1`,
    [track.userId, track.releaseId ?? null, track.id, track.releaseId ?? null,
      track.releaseId ? null : track.albumId ?? null, track.releaseId ?? null], client,
  )
  return row?.id ?? null
}

/** У standalone поиск без учёта регистра. Резервируем также закрытые и старые адреса. */
export async function isAnySmartlinkSlugTaken(
  slug: string,
  opts?: { excludeTrackId?: string; excludeSmartlinkId?: string },
  client?: PoolClient,
): Promise<boolean> {
  const trimmed = slug.trim()
  if (!trimmed) return false
  const row = await queryOne<{ taken: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM tracks WHERE LOWER(smartlink_slug) = LOWER(?) AND id IS DISTINCT FROM ?
       UNION ALL
       SELECT 1 FROM smartlinks WHERE LOWER(slug) = LOWER(?) AND id IS DISTINCT FROM ?
       UNION ALL
       SELECT 1 FROM albums WHERE LOWER(smartlink_slug) = LOWER(?)
     ) AS taken`,
    [trimmed, opts?.excludeTrackId ?? null, trimmed, opts?.excludeSmartlinkId ?? null, trimmed],
    client,
  )
  return row!.taken
}

export async function generateUniqueSmartlinkSlug(client?: PoolClient): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const slug = nanoid(10)
    if (!(await isAnySmartlinkSlugTaken(slug, undefined, client))) return slug
  }
  throw new Error("Не удалось подобрать свободный адрес смартлинка")
}
