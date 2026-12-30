import crypto from "crypto"
import type { PoolClient } from "pg"
import { promises as fs } from "fs"
import path from "path"
import { query, queryOne, clientQuery, withTransaction } from "./database"
import { getAudioDir, getUploadsBasePath } from "./tracks"

export type UploadDraftKind = "single" | "album"
export type UploadDraftStatus = "collecting" | "awaiting_payment" | "paid" | "finalized" | "expired" | "cancelled"

export interface UploadDraftPayload {
  trackName?: string
  artistName?: string
  labelName?: string
  genre?: string
  mood?: string
  shortDescription?: string
  lyricsText?: string
  lyricsAuthor?: string
  musicAuthor?: string
  musicRights?: string
  musicAiService?: string
  lyricsRights?: string
  performanceRights?: string
  isInstrumental?: boolean
  backingAuthor?: string
  /** С какой секунды начинать звук в TikTok */
  tiktokSoundStartSec?: number | null
  requestAiCover?: boolean
  /** Перенос релиза с другого дистрибьютора */
  transferFromOtherDistributor?: boolean
  transferUpc?: string
  transferIsrc?: string
  /** Название предыдущего дистрибьютора (если transferFromOtherDistributor) */
  previousDistributor?: string
  /** Оригинальная дата релиза при переносе (yyyy-MM-dd) */
  originalReleaseDate?: string
  /** Область дистрибуции: all | ru | foreign */
  streamingScope?: string
  albumTitle?: string
  albumArtistName?: string
  releaseDate?: string
  addons: {
    trackCover?: {
      enabled: boolean
      trackTitle?: string
      comment?: string
      contactType?: "telegram" | "vk" | "max"
      contactValue?: string
    }
    verticalVideo?: {
      enabled: boolean
      videosCount?: number
      trackTitle?: string
      comment?: string
      contactType?: "telegram" | "vk" | "max"
      contactValue?: string
    }
    aiMastering?: {
      enabled: boolean
      tracksCount?: number
      trackTitles?: string[]
      contactEmail?: string
      contactTelegram?: string
    }
    yandexVideoshot?: {
      enabled: boolean
      trackTitle?: string
      comment?: string
      /** Ссылка на файлообменник с готовым видеошотом (Яндекс Диск и т.п.). */
      fileUrl?: string
    }
    yandexVideoshotCreation?: {
      enabled: boolean
      trackTitle?: string
      comment?: string
    }
    yandexVideoavatar?: {
      enabled: boolean
      trackTitle?: string
      comment?: string
    }
    spotifyVideoshot?: {
      enabled: boolean
      trackTitle?: string
      comment?: string
    }
    lyricsSync?: {
      enabled: boolean
      /** Число треков для тарифа (сингл - 1, альбом - число треков). */
      tracksCount?: number
    }
    /** Источник: результат AI-генерации музыки (идемпотентность "В дистрибуцию"). */
    fromAiTracksResultId?: string
  }
  [key: string]: unknown
}

export interface UploadDraft {
  id: string
  userId: string
  kind: UploadDraftKind
  status: UploadDraftStatus
  payload: UploadDraftPayload
  audioRelPath?: string
  coverRelPath?: string
  albumId?: string
  bundleOrderId?: string
  expiresAt: string
  createdAt: string
  updatedAt: string
}

interface UploadDraftRow {
  id: string
  user_id: string
  kind: UploadDraftKind
  status: UploadDraftStatus
  payload_json: string
  audio_rel_path: string | null
  cover_rel_path: string | null
  album_id: string | null
  bundle_order_id: string | null
  expires_at: string
  created_at: string
  updated_at: string
}

function rowToDraft(row: UploadDraftRow): UploadDraft {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    status: row.status,
    payload: JSON.parse(row.payload_json) as UploadDraftPayload,
    audioRelPath: row.audio_rel_path ?? undefined,
    coverRelPath: row.cover_rel_path ?? undefined,
    albumId: row.album_id ?? undefined,
    bundleOrderId: row.bundle_order_id ?? undefined,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function getUploadDraftsDir(): Promise<string> {
  const audioDir = await getAudioDir()
  const uploadsDir = path.dirname(audioDir)
  const draftsDir = path.join(uploadsDir, "upload-drafts")
  await fs.mkdir(draftsDir, { recursive: true })
  return draftsDir
}

export async function createUploadDraft(input: {
  userId: string
  kind: UploadDraftKind
  status: UploadDraftStatus
  payload: UploadDraftPayload
  audioRelPath?: string
  coverRelPath?: string
  albumId?: string
  bundleOrderId?: string
  expiresInDays?: number
}, client?: PoolClient): Promise<UploadDraft> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const expiresInDays = input.expiresInDays ?? 7
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString()
  const row = await queryOne<UploadDraftRow>(
    `
    INSERT INTO upload_drafts (
      id, user_id, kind, status, payload_json, audio_rel_path, cover_rel_path, album_id, bundle_order_id, expires_at, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *
  `,
    [
      id,
      input.userId,
      input.kind,
      input.status,
      JSON.stringify(input.payload),
      input.audioRelPath ?? null,
      input.coverRelPath ?? null,
      input.albumId ?? null,
      input.bundleOrderId ?? null,
      expiresAt,
      now,
      now,
    ], client
  )
  if (!row) throw new Error("Не удалось создать черновик")
  return rowToDraft(row)
}

export async function getUploadDraftById(id: string, lockIn?: PoolClient): Promise<UploadDraft | null> {
  const row = await queryOne<UploadDraftRow>(
    "SELECT * FROM upload_drafts WHERE id = ?" + (lockIn ? " FOR UPDATE" : ""), [id], lockIn
  )
  return row ? rowToDraft(row) : null
}

export async function getUploadDraftByBundleOrderId(orderId: string): Promise<UploadDraft | null> {
  const row = await queryOne<UploadDraftRow>(
    "SELECT * FROM upload_drafts WHERE bundle_order_id = ? ORDER BY updated_at DESC LIMIT 1",
    [orderId]
  )
  return row ? rowToDraft(row) : null
}

export async function getUploadDraftByAlbumId(albumId: string): Promise<UploadDraft | null> {
  const row = await queryOne<UploadDraftRow>(
    "SELECT * FROM upload_drafts WHERE album_id = ? ORDER BY created_at DESC LIMIT 1",
    [albumId]
  )
  return row ? rowToDraft(row) : null
}

export async function listUploadDrafts(params?: {
  status?: UploadDraftStatus
  userId?: string
  limit?: number
}): Promise<UploadDraft[]> {
  const where: string[] = []
  const values: unknown[] = []
  if (params?.status) {
    where.push("status = ?")
    values.push(params.status)
  }
  if (params?.userId) {
    where.push("LOWER(user_id) = LOWER(?)")
    values.push(params.userId)
  }
  const limit = params?.limit ?? 200
  const sql = `SELECT * FROM upload_drafts ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT ?`
  const rows = await query<UploadDraftRow>(sql, [...values, limit])
  return rows.map(rowToDraft)
}

export type UploadDraftUpdate = Omit<
  Partial<Omit<UploadDraft, "id" | "userId" | "createdAt">>,
  "coverRelPath" | "audioRelPath" | "bundleOrderId"
> & {
  /** Передайте `null`, чтобы снять файл обложки в БД (при заказе AI-обложки). */
  coverRelPath?: string | null
  audioRelPath?: string | null
  /** Передайте `null`, чтобы отвязать неоплаченный заказ услуг после снятия допов. */
  bundleOrderId?: string | null
}

export async function updateUploadDraft(
  id: string, changes: UploadDraftUpdate | ((current: UploadDraft) => UploadDraftUpdate), client?: PoolClient,
): Promise<UploadDraft | null> {
  if (!client) return withTransaction(tx => updateUploadDraft(id, changes, tx))
  const current = await getUploadDraftById(id, client)
  if (!current) return null
  const partial = typeof changes === "function" ? changes(current) : changes
  const updatedAt = new Date().toISOString()
  const nextAudioRelPath = Object.prototype.hasOwnProperty.call(partial, "audioRelPath")
    ? partial.audioRelPath ?? null
    : current.audioRelPath ?? null
  const nextCoverRelPath = Object.prototype.hasOwnProperty.call(partial, "coverRelPath")
    ? partial.coverRelPath ?? null
    : current.coverRelPath ?? null
  const nextBundleOrderId = Object.prototype.hasOwnProperty.call(partial, "bundleOrderId")
    ? partial.bundleOrderId ?? null
    : current.bundleOrderId ?? null
  const row = await queryOne<UploadDraftRow>(
    `
    UPDATE upload_drafts
    SET status = ?, payload_json = ?, audio_rel_path = ?, cover_rel_path = ?, album_id = ?, bundle_order_id = ?, expires_at = ?, updated_at = ?
    WHERE id = ? RETURNING *
  `,
    [
      partial.status ?? current.status,
      JSON.stringify(partial.payload ?? current.payload),
      nextAudioRelPath,
      nextCoverRelPath,
      partial.albumId ?? current.albumId ?? null,
      nextBundleOrderId,
      partial.expiresAt ?? current.expiresAt,
      updatedAt,
      id,
    ], client
  )
  return row ? rowToDraft(row) : null
}

export async function deleteUploadDraft(id: string): Promise<boolean> {
  // Пока DELETE не подтверждён, файлы должны оставаться пригодными для повтора.
  const row = await withTransaction(async client => {
    const deleted = await queryOne<UploadDraftRow>("DELETE FROM upload_drafts WHERE id = ? RETURNING *", [id], client)
    if (deleted) await checkedDraftDirectory()
    return deleted
  })
  if (!row) return false
  await removeUploadDraftFiles(rowToDraft(row))
  return true
}

export async function markUploadDraftPaid(id: string, orderId: string): Promise<UploadDraft | null> {
  return updateUploadDraft(id, { status: "paid", bundleOrderId: orderId })
}

export async function markUploadDraftFinalized(id: string, client?: PoolClient, albumId?: string): Promise<UploadDraft | null> {
  const row = await queryOne<UploadDraftRow>(
    `UPDATE upload_drafts SET status = 'finalized', album_id = COALESCE(?, album_id), updated_at = NOW()
     WHERE id = ? RETURNING *`, [albumId ?? null, id], client
  )
  return row ? rowToDraft(row) : null
}

/** У каждого временного черновика одно напоминание на назначенный срок.
 * Перенос срока снова разрешает напоминание. Колокольчик и очередь TG пишутся одной транзакцией.
 */
export async function remindExpiringUploadDrafts(now = new Date()) {
  const rows = await query<{ id: string }>(
    `WITH marked AS (
       UPDATE upload_drafts d SET reminded_for = d.expires_at
       FROM cabinet_users u
       WHERE (CASE WHEN POSITION('@' IN d.user_id) > 0 THEN LOWER(d.user_id) = LOWER(u.email)
                   ELSE d.user_id = u.id END)
         AND NOT COALESCE(u.is_disabled, FALSE)
         AND d.status IN ('collecting', 'awaiting_payment')
         AND d.expires_at > ? AND d.expires_at <= ?
         AND d.reminded_for IS DISTINCT FROM d.expires_at
         AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = d.bundle_order_id AND o.status = 'paid')
       RETURNING d.id, u.id AS recipient, d.expires_at, d.kind, d.payload_json
     )
     INSERT INTO cabinet_notifications (id, user_id, type, title, body, href, entity_type, entity_id, created_at)
     SELECT 'draft:' || id || ':' || EXTRACT(EPOCH FROM expires_at)::text, recipient, 'upload_draft_expiring',
       'Срок хранения черновика заканчивается',
       COALESCE('«' || LEFT(NULLIF(BTRIM(COALESCE(payload_json::jsonb->>'albumTitle',
         payload_json::jsonb->>'trackName')), ''), 100) || '»',
         CASE WHEN kind = 'album' THEN 'Черновик альбома' ELSE 'Черновик сингла' END)
       || ' хранится до ' || TO_CHAR(expires_at AT TIME ZONE 'Europe/Moscow', 'DD.MM.YYYY HH24:MI')
       || ' по Москве. Если загрузку не удаётся завершить, напишите в поддержку до этого времени.',
       '/cabinet?support=1', 'upload_draft', id, ?
     FROM marked ON CONFLICT (id) DO NOTHING RETURNING id`,
    [now.toISOString(), new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(), now.toISOString()]
  )
  return rows.map((row) => row.id)
}

// Завершённые и просроченные черновики сохраняют имена файлов для истории.
// При проверке перед очисткой учитываем только оставшиеся рабочие ссылки.
export async function hasDraftReference(name: string, client?: PoolClient, cleanup = false) {
  return Boolean(await queryOne(
    `SELECT 1 FROM upload_drafts
     WHERE ${cleanup ? "status NOT IN ('expired', 'finalized') AND" : ""}
        (lower(audio_rel_path) = lower(?) OR lower(cover_rel_path) = lower(?)
        OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(payload_json::jsonb->'albumTracks') = 'array'
              THEN payload_json::jsonb->'albumTracks' ELSE '[]'::jsonb END
          ) AS track WHERE lower(trim(track->>'audioRelPath')) = lower(?)
        ))
     LIMIT 1`,
    [name, name, name], client,
  ))
}

export async function unlinkUnusedDraftFile(
  dir: string, name: string, id: string, strict = false, client?: PoolClient,
): Promise<void> {
  if (path.basename(name) !== name || !/\.(wav|jpg|jpeg|png)$/i.test(name)) return
  const filePath = path.join(dir, name)
  try {
    try {
      await fs.lstat(filePath + ".owner")
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
    if (!await hasDraftReference(name, client, true)) await fs.unlink(filePath)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === "ENOENT") return
    if (strict) throw error
    console.error("[upload-drafts] Media cleanup failed", { id, code })
  }
}

function collectDraftAudioRelPaths(draft: UploadDraft): string[] {
  const relPaths = new Set<string>()

  if (typeof draft.audioRelPath === "string" && draft.audioRelPath.trim()) {
    relPaths.add(draft.audioRelPath.trim())
  }

  const payload = draft.payload as Record<string, unknown>
  if (Array.isArray(payload.albumTracks)) {
    for (const track of payload.albumTracks) {
      if (!track || typeof track !== "object") continue
      const audioRelPath = (track as { audioRelPath?: unknown }).audioRelPath
      if (typeof audioRelPath === "string" && audioRelPath.trim()) {
        relPaths.add(audioRelPath.trim())
      }
    }
  }

  return [...relPaths]
}

async function removeDraftAudio(draftsDir: string, draft: UploadDraft, strict: boolean, client?: PoolClient) {
  const relPaths = collectDraftAudioRelPaths(draft)
  for (const relPath of relPaths) {
    const safeName = path.basename(relPath)
    if (safeName !== relPath || !safeName.toLowerCase().endsWith(".wav")) continue
    await unlinkUnusedDraftFile(draftsDir, safeName, draft.id, strict, client)
  }
}

export async function removeUploadDraftAudioFiles(draft: UploadDraft, strict = false, client?: PoolClient): Promise<void> {
  const { dir } = await checkedDraftDirectory()
  await removeDraftAudio(dir, draft, strict, client)
}

async function checkedDraftDirectory() {
  // Очистка не создаёт каталоги. Иначе при потере тома можно принять
  // пустую новую папку за уже очищенную и зафиксировать expired.
  const dir = path.join(await getUploadsBasePath(true), "upload-drafts")
  const stat = await fs.lstat(dir, { bigint: true })
  if (!stat.isDirectory()) throw new Error("Upload drafts directory unavailable")
  await fs.access(dir, fs.constants.W_OK | fs.constants.X_OK)
  return { dir, stat }
}

export async function removeUploadDraftFiles(draft: UploadDraft, strict = false, client?: PoolClient): Promise<void> {
  const { dir: draftsDir, stat: before } = await checkedDraftDirectory()
  if (draft.audioRelPath || draft.coverRelPath || Array.isArray((draft.payload as Record<string, unknown>).albumTracks)) {
    await removeDraftAudio(draftsDir, draft, strict, client)
    if (draft.coverRelPath && path.basename(draft.coverRelPath) === draft.coverRelPath) {
      await unlinkUnusedDraftFile(draftsDir, draft.coverRelPath, draft.id, strict, client)
    }
  } else if (/^[a-zA-Z0-9_-]+$/.test(draft.id)) {
    try {
      await fs.rm(path.join(draftsDir, draft.id), { recursive: true, force: true })
    } catch (error) {
      if (strict) throw error
    }
  }
  if (strict) {
    const { stat: after } = await checkedDraftDirectory()
    if (before.ino !== after.ino || before.dev !== after.dev) {
      throw new Error("Upload drafts directory changed")
    }
  }
}

export async function expireOverdueUploadDrafts(nowIso = new Date().toISOString()): Promise<UploadDraft[]> {
  const eligible = `d.status IN ('collecting', 'awaiting_payment')
      AND d.expires_at <= ?
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = d.bundle_order_id AND o.status = 'paid')`
  const rows = await query<{ id: string }>(
    `SELECT d.id FROM upload_drafts d WHERE ${eligible} ORDER BY d.expires_at`, [nowIso]
  )
  const drafts: UploadDraft[] = []
  let failures = 0
  for (const { id } of rows) {
    try {
      // Проверка заново под блокировкой. Если диск недоступен, следующий запуск повторит удаление.
      const expired = await withTransaction(async client => {
        const [row] = await clientQuery<UploadDraftRow>(client,
          `UPDATE upload_drafts d SET status = 'expired', updated_at = NOW()
           WHERE d.id = ? AND ${eligible} RETURNING d.*`, [id, nowIso])
        if (!row) return
        const draft = rowToDraft(row)
        await removeUploadDraftFiles(draft, true, client)
        return draft
      })
      if (expired) drafts.push(expired)
    } catch {
      failures++
    }
  }
  if (failures) throw new Error("Не удалось удалить временные загрузки (" + failures + ")")
  return drafts
}
