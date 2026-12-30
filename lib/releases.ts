import crypto from "crypto"
import { promises as fs } from "fs"
import path from "path"
import type { PoolClient } from "pg"
import { clientExecute, clientQuery, normalizePgTimestamptz, query, queryOne, withTransaction } from "./database"
import { getCabinetUserByEmail } from "./cabinet-users"
import { deleteLockedReleaseTracks, getTracksByReleaseId, getUploadsBasePath, removeUnreferencedMedia } from "./tracks"
import type { UploadDraftPayload } from "./upload-drafts"
import { parseCoverAiLevel, type CoverAiLevel } from "./cover-ai-level"
import { normalizeArtistForPolicy } from "./artist-name-normalize"
import {
  RELEASE_DATE_OCCUPYING_STATUSES,
  toReleaseDateYyyyMmDd,
} from "./release-date-validation"

export type ReleaseKind = "single" | "album"

export type ReleaseStatus =
  | "draft"
  | "awaiting_payment"
  | "upload_pending"
  | "on_moderation"
  | "sent_to_platforms"
  | "approved_by_platforms"
  | "released"
  | "rejected"
  | "postponed"

/** Статусы, в которых артист может править релиз в мастере. */
export const RELEASE_EDITABLE_STATUSES: readonly ReleaseStatus[] = [
  "draft",
  "awaiting_payment",
  "upload_pending",
  "rejected",
] as const

export function isReleaseEditableStatus(status: ReleaseStatus): boolean {
  return (RELEASE_EDITABLE_STATUSES as readonly string[]).includes(status)
}

export type ReleaseAddonsPayload = UploadDraftPayload["addons"]

export interface Release {
  id: string
  userId: string
  kind: ReleaseKind
  title: string
  artistName: string
  labelName: string
  coverPath: string
  releaseDate?: string
  upc?: string
  status: ReleaseStatus
  wizardStep: number
  addons: ReleaseAddonsPayload
  requestAiCover: boolean
  /** Обложка создана при помощи ИИ: null - не выбрано. */
  coverCreatedWithAi: CoverAiLevel | null
  /** Согласие на дату релиза ранее 14 календарных дней. */
  acceptShortReleaseDate: boolean
  bundleOrderId?: string
  albumId?: string
  /** AI-анализ релиза (заполняется в админке). */
  aiAnalysisText?: string | null
  createdAt: string
  updatedAt: string
}

export interface ReleaseRow {
  id: string
  user_id: string
  kind: ReleaseKind
  title: string
  artist_name: string
  label_name: string | null
  cover_path: string
  release_date: string | null
  upc: string | null
  status: string
  wizard_step: number
  addons_json: string
  request_ai_cover: boolean | null
  cover_created_with_ai?: string | boolean | null
  accept_short_release_date?: boolean | null
  bundle_order_id: string | null
  album_id: string | null
  ai_analysis_text?: string | null
  created_at: string
  updated_at: string
}

function parseAddons(json: string): ReleaseAddonsPayload {
  try {
    const parsed = JSON.parse(json) as ReleaseAddonsPayload
    return parsed && typeof parsed === "object" ? parsed : {}
  } catch {
    return {}
  }
}

export function rowToRelease(row: ReleaseRow): Release {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    title: row.title,
    artistName: row.artist_name,
    labelName: row.label_name ?? "Parallax Music",
    coverPath: row.cover_path,
    releaseDate: row.release_date ?? undefined,
    upc: row.upc ?? undefined,
    status: row.status as ReleaseStatus,
    wizardStep: row.wizard_step,
    addons: parseAddons(row.addons_json),
    requestAiCover: row.request_ai_cover === true,
    coverCreatedWithAi: parseCoverAiLevel(row.cover_created_with_ai),
    acceptShortReleaseDate: row.accept_short_release_date === true,
    bundleOrderId: row.bundle_order_id ?? undefined,
    albumId: row.album_id ?? undefined,
    aiAnalysisText: row.ai_analysis_text?.trim() ? row.ai_analysis_text : null,
    createdAt: normalizePgTimestamptz(row.created_at),
    updatedAt: normalizePgTimestamptz(row.updated_at),
  }
}

export async function getReleasesDir(): Promise<string> {
  const base = await getUploadsBasePath()
  const dir = path.join(base, "releases")
  try {
    await fs.access(dir)
  } catch {
    await fs.mkdir(dir, { recursive: true })
  }
  return dir
}

export async function getReleaseMediaDir(releaseId: string): Promise<string> {
  const dir = path.join(await getReleasesDir(), releaseId)
  try {
    await fs.access(dir)
  } catch {
    await fs.mkdir(dir, { recursive: true })
  }
  return dir
}

export async function getReleaseById(id: string, lockIn?: PoolClient): Promise<Release | null> {
  const sql = "SELECT * FROM releases WHERE id = ?"
  const row = lockIn
    ? (await clientQuery<ReleaseRow>(lockIn, sql + " FOR UPDATE", [id]))[0]
    : await queryOne<ReleaseRow>(sql, [id])
  return row ? rowToRelease(row) : null
}

/** Как при отправке на модерацию, сначала блокируем релиз, затем его актуальные треки. */
export async function lockEditableReleaseTracks(
  client: PoolClient, releaseId: string, email: string, kind: ReleaseKind,
) {
  const release = await getReleaseById(releaseId, client)
  if (!release || release.userId.toLowerCase() !== email.toLowerCase() ||
      release.kind !== kind || !isReleaseEditableStatus(release.status)) return null
  const tracks = await getTracksByReleaseId(releaseId, client)
  if (tracks.some(track => track.userId.toLowerCase() !== email.toLowerCase())) return null
  return { release, tracks }
}

export async function reorderReleaseTracks(releaseId: string, email: string, trackIds: string[]) {
  return withTransaction(async client => {
    const current = await lockEditableReleaseTracks(client, releaseId, email, "album")
    const ids = new Set(trackIds)
    if (!current || ids.size !== trackIds.length || ids.size !== current.tracks.length ||
        current.tracks.some(track => !ids.has(track.id))) return null

    const changed = await clientExecute(client,
      `UPDATE tracks t SET track_order = requested.position - 1,
         updated_at = GREATEST(NOW(), t.updated_at + INTERVAL '1 millisecond')
       FROM unnest(?::text[]) WITH ORDINALITY AS requested(id, position)
       WHERE t.id = requested.id AND t.release_id = ?`, [trackIds, releaseId])
    if (changed !== trackIds.length) throw new Error("Не удалось обновить весь порядок треков")
    return getTracksByReleaseId(releaseId, client)
  })
}

export async function setLockedReleaseStatus(
  client: PoolClient, id: string, status: ReleaseStatus, releaseDate?: string | null
): Promise<Release> {
  const row = await queryOne<ReleaseRow>(
    `UPDATE releases SET status = ?, release_date = CASE WHEN ?::boolean THEN ? ELSE release_date END,
     pricing_snapshot = CASE
       WHEN ?::boolean AND (pricing_snapshot IS NOT NULL OR status NOT IN ('draft', 'awaiting_payment'))
       THEN COALESCE(pricing_snapshot, '{}'::jsonb) || jsonb_build_object('date', ?::text)
       ELSE pricing_snapshot END,
     updated_at = GREATEST(NOW(), updated_at + INTERVAL '1 millisecond') WHERE id = ? RETURNING *`,
    [status, releaseDate !== undefined, releaseDate ?? null, releaseDate !== undefined, releaseDate ?? null, id], client
  )
  if (!row) throw new Error("Не удалось обновить статус релиза")
  return rowToRelease(row)
}

export async function getReleaseByAlbumId(albumId: string): Promise<Release | null> {
  const row = await queryOne<ReleaseRow>(
    "SELECT * FROM releases WHERE album_id = ? ORDER BY updated_at DESC LIMIT 1",
    [albumId]
  )
  return row ? rowToRelease(row) : null
}

export async function listReleasesByUserId(userId: string, limit = 100): Promise<Release[]> {
  const rows = await query<ReleaseRow>(
    `SELECT * FROM releases WHERE LOWER(user_id) = LOWER(?) ORDER BY updated_at DESC LIMIT ?`,
    [userId, limit]
  )
  return rows.map(rowToRelease)
}

/** Есть ли у того же артиста другой релиз на эту дату в статусе "модерация и выше". */
export async function findUserReleaseOccupyingDate(
  userId: string,
  releaseDateYmd: string,
  excludeReleaseId?: string,
  artistName?: string | null,
  client?: PoolClient
): Promise<Release | null> {
  const target = toReleaseDateYyyyMmDd(releaseDateYmd)
  if (!target) return null
  const artistNorm = normalizeArtistForPolicy(artistName ?? "")
  if (!artistNorm) return null
  const sql = `SELECT * FROM releases WHERE LOWER(user_id) = LOWER(?)
    AND status = ANY(?::text[]) AND LEFT(TRIM(release_date), 10) = ?`
  const args = [userId, RELEASE_DATE_OCCUPYING_STATUSES, target]
  const rows = client ? await clientQuery<ReleaseRow>(client, sql, args) : await query<ReleaseRow>(sql, args)
  const releases = rows.map(rowToRelease)
  for (const r of releases) {
    if (excludeReleaseId && r.id === excludeReleaseId) continue
    if (normalizeArtistForPolicy(r.artistName) !== artistNorm) continue
    if (toReleaseDateYyyyMmDd(r.releaseDate) === target) return r
  }
  return null
}

export async function listActiveReleasesByUserId(userId: string): Promise<Release[]> {
  const rows = await query<ReleaseRow>(
    `SELECT * FROM releases WHERE LOWER(user_id) = LOWER(?)
     AND status IN ('draft', 'awaiting_payment', 'upload_pending', 'rejected')
     ORDER BY updated_at DESC`,
    [userId]
  )
  return rows.map(rowToRelease)
}

export type CreateReleaseInput = {
  userId: string
  kind?: ReleaseKind
  title?: string
  artistName?: string
  labelName?: string
  coverPath?: string
  releaseDate?: string
  upc?: string
  wizardStep?: number
  requestAiCover?: boolean
  coverCreatedWithAi?: CoverAiLevel | null
  acceptShortReleaseDate?: boolean
}

export async function createRelease(data: CreateReleaseInput, client?: PoolClient): Promise<Release> {
  const now = new Date().toISOString()
  const release: Release = {
    id: crypto.randomUUID(),
    userId: data.userId,
    kind: data.kind ?? "single",
    title: data.title ?? "",
    artistName: data.artistName ?? "",
    labelName: data.labelName ?? "Parallax Music",
    coverPath: data.coverPath ?? "",
    releaseDate: data.releaseDate,
    upc: data.upc,
    status: "draft",
    wizardStep: data.wizardStep ?? 1,
    addons: {},
    requestAiCover: data.requestAiCover === true,
    coverCreatedWithAi: parseCoverAiLevel(data.coverCreatedWithAi),
    acceptShortReleaseDate: data.acceptShortReleaseDate === true,
    createdAt: now,
    updatedAt: now,
  }

  const inserted = await queryOne<{ id: string }>(
    `INSERT INTO releases (
      id, user_id, kind, title, artist_name, label_name, cover_path, release_date, upc,
      status, wizard_step, addons_json, request_ai_cover, cover_created_with_ai,
      accept_short_release_date, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [
      release.id,
      release.userId,
      release.kind,
      release.title,
      release.artistName,
      release.labelName,
      release.coverPath,
      release.releaseDate ?? null,
      release.upc ?? null,
      release.status,
      release.wizardStep,
      JSON.stringify(release.addons),
      release.requestAiCover,
      release.coverCreatedWithAi,
      release.acceptShortReleaseDate,
      release.createdAt,
      release.updatedAt,
    ], client
  )
  if (!inserted) throw new Error("Не удалось создать релиз")

  return release
}

export type UpdateReleaseInput = Partial<{
  kind: ReleaseKind
  title: string
  artistName: string
  labelName: string
  coverPath: string
  releaseDate: string | null
  upc: string | null
  status: ReleaseStatus
  wizardStep: number
  addons: ReleaseAddonsPayload
  requestAiCover: boolean
  coverCreatedWithAi: CoverAiLevel | null
  acceptShortReleaseDate: boolean
  bundleOrderId: string | null
  albumId: string | null
  aiAnalysisText: string | null
}>

export async function updateRelease(
  id: string,
  partial: UpdateReleaseInput,
  expectedUpdatedAt?: string,
): Promise<Release | null> {
  const current = await getReleaseById(id)
  if (!current) return null

  const updated: Release = {
    ...current,
    kind: partial.kind ?? current.kind,
    title: partial.title ?? current.title,
    artistName: partial.artistName ?? current.artistName,
    labelName: partial.labelName ?? current.labelName,
    coverPath: partial.coverPath ?? current.coverPath,
    status: partial.status ?? current.status,
    wizardStep: partial.wizardStep ?? current.wizardStep,
    requestAiCover: partial.requestAiCover ?? current.requestAiCover,
    coverCreatedWithAi:
      partial.coverCreatedWithAi !== undefined
        ? partial.coverCreatedWithAi
        : current.coverCreatedWithAi,
    acceptShortReleaseDate:
      partial.acceptShortReleaseDate !== undefined
        ? partial.acceptShortReleaseDate
        : current.acceptShortReleaseDate,
    releaseDate: partial.releaseDate === null ? undefined : (partial.releaseDate ?? current.releaseDate),
    upc: partial.upc === null ? undefined : (partial.upc ?? current.upc),
    bundleOrderId: partial.bundleOrderId === null ? undefined : (partial.bundleOrderId ?? current.bundleOrderId),
    albumId: partial.albumId === null ? undefined : (partial.albumId ?? current.albumId),
    aiAnalysisText:
      partial.aiAnalysisText !== undefined
        ? partial.aiAnalysisText?.trim()
          ? partial.aiAnalysisText.trim()
          : null
        : current.aiAnalysisText,
    addons: partial.addons ?? current.addons,
    updatedAt: new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString(),
  }

  const guard = expectedUpdatedAt
    ? " AND date_trunc('milliseconds', updated_at) = ?::timestamptz AND status = ? AND bundle_order_id IS NOT DISTINCT FROM ?::text"
    : ""
  const updatedRow = await queryOne<ReleaseRow>(
    `UPDATE releases SET
      kind = ?, title = ?, artist_name = ?, label_name = ?, cover_path = ?,
      release_date = CASE WHEN ?::boolean THEN ? ELSE release_date END, upc = ?, status = ?, wizard_step = ?, addons_json = ?,
      request_ai_cover = ?, cover_created_with_ai = ?, accept_short_release_date = ?,
      bundle_order_id = ?, album_id = ?, ai_analysis_text = ?, updated_at = ?
    WHERE id = ?${guard} RETURNING *`,
    [
      updated.kind,
      updated.title,
      updated.artistName,
      updated.labelName,
      updated.coverPath,
      partial.releaseDate !== undefined,
      updated.releaseDate ?? null,
      updated.upc ?? null,
      updated.status,
      updated.wizardStep,
      JSON.stringify(updated.addons),
      updated.requestAiCover,
      updated.coverCreatedWithAi,
      updated.acceptShortReleaseDate,
      updated.bundleOrderId ?? null,
      updated.albumId ?? null,
      updated.aiAnalysisText ?? null,
      updated.updatedAt,
      id,
      ...(expectedUpdatedAt ? [expectedUpdatedAt, current.status, current.bundleOrderId ?? null] : []),
    ]
  )

  return updatedRow ? rowToRelease(updatedRow) : null
}

export async function markReleasePaid(id: string, orderId: string): Promise<Release | null> {
  // Не перезаписывать изменения формы или привязку другого заказа при позднем уведомлении.
  const row = await queryOne<ReleaseRow>(
    `UPDATE releases SET bundle_order_id = ?
     WHERE id = ? AND (bundle_order_id IS NULL OR bundle_order_id = ?) RETURNING *`,
    [orderId, id, orderId]
  )
  return row ? rowToRelease(row) : null
}

export async function deleteRelease(id: string, userEmail: string): Promise<boolean> {
  const media = await withTransaction(async client => {
    const owner = await getCabinetUserByEmail(userEmail, { lockIn: client })
    const release = await getReleaseById(id, client)
    if (!owner || !release || release.userId.toLowerCase() !== owner.email.toLowerCase() ||
        release.status !== "draft") return null

    const tracks = await deleteLockedReleaseTracks(client, id, owner)
    const removed = await clientExecute(client,
      `DELETE FROM releases WHERE id = ? AND status = 'draft'
       AND NOT EXISTS (SELECT 1 FROM tracks WHERE release_id = ?)`, [id, id])
    if (removed !== 1) throw new Error("Не удалось удалить черновик целиком")

    const paths = new Set([release.coverPath, ...tracks.flatMap(track => [track.audio_path, track.cover_path])])
    if (release.albumId) {
      const album = await queryOne<{ cover_path: string }>(
        `DELETE FROM albums WHERE id = ? AND LOWER(user_id) = LOWER(?)
         AND NOT EXISTS (SELECT 1 FROM tracks WHERE album_id = ?)
         AND NOT EXISTS (SELECT 1 FROM releases WHERE album_id = ?) RETURNING cover_path`,
        [release.albumId, owner.email, release.albumId, release.albumId], client)
      if (album) paths.add(album.cover_path)
    }
    return paths
  })
  if (!media) return false

  // После COMMIT сохраняем общие файлы, на которые ещё ссылаются другие записи.
  for (const file of media) await removeUnreferencedMedia(file, id)
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    await fs.rmdir(path.join(await getUploadsBasePath(), "releases", id)).catch(() => {})
  }

  try {
    const { deleteReleaseEntityVersions } = await import("./release-entity-versions")
    await deleteReleaseEntityVersions(id)
  } catch {
    // ignore
  }

  return true
}

export function releasePayloadForPricing(release: Release): UploadDraftPayload {
  const title = release.title.trim() || undefined
  const artist = release.artistName.trim() || undefined
  return {
    addons: release.addons,
    requestAiCover: release.requestAiCover,
    releaseDate: release.releaseDate,
    trackName: release.kind === "album" ? undefined : title,
    artistName: artist,
    albumTitle: release.kind === "album" ? title : undefined,
    albumArtistName: release.kind === "album" ? artist : undefined,
  }
}
