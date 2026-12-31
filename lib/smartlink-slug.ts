import { nanoid } from "nanoid"
import type { PoolClient } from "pg"
import { queryOne } from "./database"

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
