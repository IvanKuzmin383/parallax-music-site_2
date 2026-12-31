import { promises as fs } from "fs"
import path from "path"
import crypto from "crypto"
import { getCoversDir, parsePlatformLinks } from "./tracks"
import { normalizePlatformLinks, type PlatformLinks } from "./smartlink-platforms"
import { SMARTLINK_SLUG_REGEX } from "./smartlink-track-visibility"
import type { PoolClient } from "pg"
import { query, queryOne, execute, clientExecute } from "./database"

export interface Album {
  id: string
  userId: string
  title: string
  artistName: string
  labelName: string
  coverPath: string
  releaseDate?: string
  createdAt: string
  updatedAt: string
}

export interface AlbumRow {
  id: string
  user_id: string
  title: string
  artist_name: string
  label_name: string | null
  cover_path: string
  release_date: string | null
  created_at: string
  updated_at: string
}

export function rowToAlbum(row: AlbumRow): Album {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    artistName: row.artist_name,
    labelName: row.label_name ?? "Parallax Music",
    coverPath: row.cover_path,
    releaseDate: row.release_date ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export type AlbumLink = { slug: string; platformLinks: PlatformLinks }
type AlbumLinkRow = { smartlink_slug: string | null; platform_links: string | null }

function albumLink(row?: AlbumLinkRow): AlbumLink | undefined {
  if (!row?.smartlink_slug || !SMARTLINK_SLUG_REGEX.test(row.smartlink_slug)) return
  return { slug: row.smartlink_slug, platformLinks: normalizePlatformLinks(parsePlatformLinks(row.platform_links)) }
}

// В админке ссылки редактируют и до выпуска. В кабинет передаём только публичные.
export async function getAllAlbums() {
  const rows = await query<AlbumRow & AlbumLinkRow>("SELECT * FROM albums")
  return rows.map(row => ({ ...rowToAlbum(row), albumLink: albumLink(row) }))
}

const RELEASED_ALBUM = `NULLIF(trim(a.cover_path), '') IS NOT NULL AND EXISTS (
  SELECT 1 FROM tracks t
  WHERE t.album_id = a.id AND t.status = 'released' AND LOWER(t.user_id) = LOWER(a.user_id)
)`

// При конфликте адресов не предлагать ссылку на чужую страницу под видом альбома.
export const CABINET_ALBUM_LINK = `a.smartlink_slug IS NOT NULL AND ${RELEASED_ALBUM}
  AND NOT EXISTS (SELECT 1 FROM tracks other WHERE other.smartlink_slug = a.smartlink_slug)
  AND NOT EXISTS (SELECT 1 FROM smartlinks s WHERE LOWER(s.slug) = LOWER(a.smartlink_slug))`

export async function getCabinetAlbumLink(id: string, owner: string) {
  return albumLink(await queryOne<AlbumLinkRow>(
    `SELECT a.smartlink_slug, a.platform_links FROM albums a
     WHERE a.id = ? AND LOWER(a.user_id) = LOWER(?) AND ${CABINET_ALBUM_LINK}`, [id, owner],
  ))
}

export async function getAlbumById(id: string): Promise<Album | null> {
  const row = await queryOne<AlbumRow>("SELECT * FROM albums WHERE id = ?", [id])
  return row ? rowToAlbum(row) : null
}

/** Исторический адрес альбома. Промо отдельного трека не открывает альбом. */
export async function getReleasedAlbumBySmartlinkSlug(slug: string) {
  const row = await queryOne<Pick<AlbumRow, "id" | "title" | "artist_name" | "cover_path"> & {
    platform_links: string | null
  }>(
    `SELECT a.id, a.title, a.artist_name, a.cover_path, a.platform_links
     FROM albums a
     WHERE a.smartlink_slug = ?
       AND ${RELEASED_ALBUM}`,
    [slug],
  )
  if (!row?.cover_path?.trim()) return null
  return {
    id: row.id,
    title: row.title,
    artistName: row.artist_name,
    coverPath: row.cover_path,
    platformLinks: normalizePlatformLinks(parsePlatformLinks(row.platform_links)),
  }
}

export async function getAlbumsByUserId(userId: string): Promise<Album[]> {
  const rows = await query<AlbumRow>("SELECT * FROM albums WHERE LOWER(user_id) = LOWER(?)", [userId])
  return rows.map(rowToAlbum)
}

export async function createAlbum(
  data: Omit<Album, "id" | "createdAt" | "updatedAt">,
  client?: PoolClient
): Promise<Album> {
  const now = new Date().toISOString()
  const album: Album = {
    ...data,
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  }

  const insert = client ? clientExecute.bind(null, client) : execute
  await insert(
    `
    INSERT INTO albums (id, user_id, title, artist_name, label_name, cover_path, release_date, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    [
      album.id,
      album.userId,
      album.title,
      album.artistName,
      album.labelName,
      album.coverPath,
      album.releaseDate ?? null,
      album.createdAt,
      album.updatedAt,
    ]
  )

  if (process.env.NODE_ENV === "development") {
    console.log("[albums] Created album", { id: album.id, userId: album.userId, title: album.title })
  }

  return album
}

/** При повторной отправке альбом уже заблокирован. Адрес, ссылки площадок и файлы сохраняются. */
export async function saveSubmittedAlbum(
  client: PoolClient,
  albumId: string | undefined,
  data: Omit<Album, "id" | "createdAt" | "updatedAt">
): Promise<string> {
  if (!albumId) return (await createAlbum(data, client)).id
  const changed = await clientExecute(client,
    `UPDATE albums SET title = ?, artist_name = ?, label_name = ?, cover_path = ?,
       release_date = ?, updated_at = NOW()
     WHERE id = ? AND LOWER(user_id) = LOWER(?)`,
    [data.title, data.artistName, data.labelName, data.coverPath, data.releaseDate ?? null, albumId, data.userId])
  if (changed !== 1) throw new Error("Не удалось обновить альбом")
  return albumId
}

export async function updateAlbum(
  id: string,
  partial: Partial<Omit<Album, "id" | "userId" | "createdAt">>
): Promise<Album | null> {
  const current = await getAlbumById(id)
  if (!current) return null

  const updated: Album = {
    ...current,
    ...partial,
    updatedAt: new Date().toISOString(),
  }

  await execute(
    `
    UPDATE albums SET title = ?, artist_name = ?, label_name = ?, cover_path = ?,
      release_date = CASE WHEN ?::boolean THEN ? ELSE release_date END, updated_at = ?
    WHERE id = ?
  `,
    [
      updated.title,
      updated.artistName,
      updated.labelName,
      updated.coverPath,
      partial.releaseDate !== undefined,
      updated.releaseDate ?? null,
      updated.updatedAt,
      id,
    ]
  )

  if (process.env.NODE_ENV === "development") {
    console.log("[albums] Updated album", { id: updated.id, title: updated.title })
  }

  return getAlbumById(id)
}

export async function deleteAlbum(id: string): Promise<boolean> {
  const album = await getAlbumById(id)
  if (!album) return false

  try {
    try {
      await fs.unlink(album.coverPath)
      if (process.env.NODE_ENV === "development") {
        console.log("[albums] Deleted cover file:", album.coverPath)
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error("[albums] Error deleting cover file:", error)
      }
    }
  } catch (error) {
    console.error("[albums] Error deleting album files:", error)
  }

  const changes = await execute("DELETE FROM albums WHERE id = ?", [id])

  if (process.env.NODE_ENV === "development" && changes > 0) {
    console.log("[albums] Deleted album", { id: album.id, title: album.title })
  }

  return changes > 0
}

export async function createAlbumCoverPathFromUpload(
  coverFile: File,
  albumId?: string
): Promise<string> {
  const coversDir = await getCoversDir()
  const { writeFile } = await import("fs/promises")
  const coverExt = coverFile.name.toLowerCase().split(".").pop() || "jpg"
  const targetAlbumId = albumId ?? crypto.randomUUID()
  const coverPath = path.join(coversDir, `album-${targetAlbumId}.${coverExt}`)
  const coverBuffer = Buffer.from(await coverFile.arrayBuffer())
  await writeFile(coverPath, coverBuffer)
  return coverPath
}
