import { promises as fs } from "fs"
import path from "path"
import crypto from "crypto"
import { storageRoot } from "./storage-root"
import { findActiveImportId, generateUniqueSmartlinkSlug } from "./smartlink-slug"
import type { TrackGenre, TrackMood, TrackStreamingScope } from "./track-constants"
import { normalizeStreamingScope } from "./track-constants"
import { mergePartialPlatformLinks, type PlatformLinks } from "./smartlink-platforms"
import {
  parseSmartlinkThemeJson,
  serializeSmartlinkTheme,
  type SmartlinkTheme,
} from "./smartlink-theme"
import type { PoolClient } from "pg"
import { clientExecute, clientQuery, query, queryOne, execute, normalizePgTimestamptz, withTransaction } from "./database"
import { getCabinetUserByEmail, type CabinetUser } from "./cabinet-users"
import { returnFixPackCredits } from "./fix-pack-moderation-credits"
import { shouldDeductFixPackCreditsOnUpload } from "./fix-pricing-legacy"
import {
  parseTrackAiLabeling,
  type TrackAiLabeling,
} from "./track-ai-labeling"
import {
  parseModerationNotesHistory,
  serializeModerationNotesHistory,
  type ModerationNoteHistoryEntry,
} from "./moderation-note-history"
export {
  GENRES,
  TRACK_MOODS,
  STREAMING_SCOPES,
  STREAMING_SCOPE_OPTIONS,
  normalizeStreamingScope,
  type TrackGenre,
  type TrackMood,
  type TrackStreamingScope,
} from "./track-constants"

export type TrackStatus =
  | "draft"
  | "upload_pending"
  | "on_moderation"
  | "sent_to_platforms"
  | "approved_by_platforms"
  | "released"
  | "rejected"
  | "postponed"

export interface Track {
  id: string
  userId: string
  albumId?: string
  releaseId?: string
  trackOrder?: number
  trackName: string
  /** Версия трека (Radio Edit, Remix и т.п.), опционально. */
  trackVersion: string
  artistName: string
  labelName: string
  genre: TrackGenre
  mood: TrackMood | ""
  shortDescription: string
  lyricsText: string
  lyricsLanguage: string
  /**
   * Подтверждение в кабинете: слова совпадают с указанным текстом.
   * Сбрасывается при изменении lyricsText.
   */
  lyricsMatchConfirmed: boolean
  musicAuthor: string
  lyricsAuthor: string
  musicRights: string
  musicAiService: string
  lyricsRights: string
  performanceRights: string
  isInstrumental: boolean
  /** Ненормативная лексика: null - не выбрано (обязательно Да/Нет). */
  hasExplicitLanguage: boolean | null
  backingAuthor: string
  /** С какой секунды начинать звук в TikTok (0 = с начала). */
  tiktokSoundStartSec?: number | null
  /**AI-маркировка трека. */
  aiLabeling?: TrackAiLabeling | null
  coverPath: string
  /** Пользователь заказал ИИ-обложку; файла обложки ещё нет (coverPath может быть пустым). */
  needsAiCover: boolean
  audioPath: string
  status: TrackStatus
  releaseDate?: string
  moderationNote?: string | null
  /** Архив предыдущих комментариев модерации */
  moderationNotesHistory?: ModerationNoteHistoryEntry[]
  /** Внутренний артикул релиза (например PRLXM000025) */
  catalogNumber?: string | null
  upc?: string | null
  isrc?: string | null
  /** Релиз перенесён с другого дистрибьютора (ожидаются UPC и ISRC) */
  transferFromOtherDistributor?: boolean
  /** Название предыдущего дистрибьютора при переносе */
  previousDistributor?: string | null
  /** Дата первой публикации на площадках (при переносе) */
  originalReleaseDate?: string | null
  /** Область дистрибуции на стриминг-площадках */
  streamingScope: TrackStreamingScope
  smartlinkSlug?: string
  platformLinks?: PlatformLinks
  /** Оформление публичного смартлинка */
  smartlinkTheme?: SmartlinkTheme
  /** Промо: публичный смартлинк до статуса released (on_moderation и др.). */
  smartlinkPublic?: boolean
  /** Списан ли Fix-слот при отправке на модерацию (новый тариф Fix). */
  fixPackCreditsCharged: boolean
  /** AI-анализ (legacy-сингл без releases; иначе канон в releases.ai_analysis_text). */
  aiAnalysisText?: string | null
  createdAt: string
  updatedAt: string
}

export interface TrackRow {
  id: string
  user_id: string
  album_id: string | null
  release_id: string | null
  track_order: number | null
  track_name: string
  track_version?: string | null
  artist_name: string
  label_name: string | null
  genre: string
  mood: string | null
  short_description: string | null
  lyrics_text: string | null
  lyrics_language?: string | null
  lyrics_match_confirmed?: boolean | null
  ai_labeling_json?: string | null
  music_author: string | null
  lyrics_author: string | null
  music_rights: string | null
  music_ai_service: string | null
  lyrics_rights: string | null
  performance_rights: string | null
  is_instrumental: boolean | null
  has_explicit_language?: boolean | null
  backing_author: string | null
  tiktok_sound_start_sec: number | null
  cover_path: string
  needs_ai_cover?: boolean | null
  audio_path: string
  status: string
  release_date: string | null
  moderation_note: string | null
  moderation_notes_json?: string | null
  catalog_number: string | null
  upc: string | null
  isrc: string | null
  transfer_from_other_distributor?: boolean | null
  previous_distributor?: string | null
  original_release_date?: string | null
  streaming_scope?: string | null
  smartlink_slug: string | null
  platform_links: string | null
  smartlink_theme?: string | null
  smartlink_public?: boolean | null
  fix_pack_credits_charged?: boolean | null
  ai_analysis_text?: string | null
  created_at: string
  updated_at: string
}

export function parsePlatformLinks(value: string | null): PlatformLinks | undefined {
  if (value?.trim()) {
    try {
      return JSON.parse(value) as PlatformLinks
    } catch {
      return undefined
    }
  }
}

export function rowToTrack(row: TrackRow): Track {
  const platformLinks = parsePlatformLinks(row.platform_links)
  return {
    id: row.id,
    userId: row.user_id,
    albumId: row.album_id ?? undefined,
    releaseId: row.release_id ?? undefined,
    trackOrder: row.track_order ?? undefined,
    trackName: row.track_name,
    trackVersion: row.track_version ?? "",
    artistName: row.artist_name,
    labelName: row.label_name ?? "Parallax Music",
    genre: row.genre as TrackGenre,
    mood: (row.mood ?? "") as TrackMood | "",
    shortDescription: row.short_description ?? "",
    lyricsText: row.lyrics_text ?? "",
    lyricsLanguage: row.lyrics_language ?? "",
    lyricsMatchConfirmed: row.lyrics_match_confirmed === true,
    aiLabeling: (() => {
      if (!row.ai_labeling_json?.trim()) return null
      try {
        return parseTrackAiLabeling(JSON.parse(row.ai_labeling_json))
      } catch {
        return null
      }
    })(),
    musicAuthor: row.music_author ?? "",
    lyricsAuthor: row.lyrics_author ?? "",
    musicRights: row.music_rights ?? "",
    musicAiService: row.music_ai_service ?? "",
    lyricsRights: row.lyrics_rights ?? "",
    performanceRights: row.performance_rights ?? "",
    isInstrumental: row.is_instrumental === true,
    hasExplicitLanguage:
      row.has_explicit_language === true ? true : row.has_explicit_language === false ? false : null,
    backingAuthor: row.backing_author ?? "",
    tiktokSoundStartSec:
      row.tiktok_sound_start_sec == null || !Number.isFinite(Number(row.tiktok_sound_start_sec))
        ? null
        : Math.trunc(Number(row.tiktok_sound_start_sec)),
    coverPath: row.cover_path,
    needsAiCover: row.needs_ai_cover === true,
    audioPath: row.audio_path,
    status: row.status as TrackStatus,
    releaseDate: row.release_date ?? undefined,
    moderationNote: row.moderation_note ?? null,
    moderationNotesHistory: parseModerationNotesHistory(row.moderation_notes_json),
    catalogNumber: row.catalog_number ?? undefined,
    upc: row.upc ?? undefined,
    isrc: row.isrc ?? undefined,
    transferFromOtherDistributor: row.transfer_from_other_distributor === true,
    previousDistributor: row.previous_distributor ?? undefined,
    originalReleaseDate: row.original_release_date ?? undefined,
    streamingScope: normalizeStreamingScope(row.streaming_scope),
    smartlinkSlug: row.smartlink_slug ?? undefined,
    platformLinks,
    smartlinkTheme: parseSmartlinkThemeJson(row.smartlink_theme),
    smartlinkPublic: row.smartlink_public === true,
    fixPackCreditsCharged: row.fix_pack_credits_charged === true,
    aiAnalysisText: row.ai_analysis_text?.trim() ? row.ai_analysis_text : null,
    createdAt: normalizePgTimestamptz(row.created_at),
    updatedAt: normalizePgTimestamptz(row.updated_at),
  }
}

export const getUploadsBasePath = storageRoot("uploads")

async function mediaDirectory(name: "audio" | "covers"): Promise<string> {
  const dir = path.join(await getUploadsBasePath(), name)
  try {
    if (!(await fs.stat(dir)).isDirectory()) throw new Error("Invalid media directory")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    await fs.mkdir(dir, { recursive: true })
    await getUploadsBasePath(true)
  }
  return dir
}

export async function getAudioDir(): Promise<string> {
  return mediaDirectory("audio")
}

export async function getCoversDir(): Promise<string> {
  return mediaDirectory("covers")
}

export async function getAllTracks(): Promise<Track[]> {
  const rows = await query<TrackRow>("SELECT * FROM tracks")
  return rows.map(rowToTrack)
}

export async function getTracksByUserId(userId: string): Promise<Track[]> {
  const rows = await query<TrackRow>("SELECT * FROM tracks WHERE LOWER(user_id) = LOWER(?)", [userId])
  return rows.map(rowToTrack)
}

export async function getTrackById(id: string, lockIn?: PoolClient): Promise<Track | null> {
  const row = await queryOne<TrackRow>(
    "SELECT * FROM tracks WHERE id = ?" + (lockIn ? " FOR UPDATE" : ""), [id], lockIn
  )
  return row ? rowToTrack(row) : null
}

export async function getTrackBySmartlinkSlug(slug: string): Promise<Track | null> {
  const row = await queryOne<TrackRow>("SELECT * FROM tracks WHERE smartlink_slug = ?", [slug])
  return row ? rowToTrack(row) : null
}

export async function getTracksByAlbumId(albumId: string, lockIn?: PoolClient): Promise<Track[]> {
  const sql = "SELECT * FROM tracks WHERE album_id = ?"
  const rows = lockIn
    ? await clientQuery<TrackRow>(lockIn, sql + " ORDER BY track_order, created_at, id FOR UPDATE", [albumId])
    : await query<TrackRow>(sql, [albumId])
  return rows.map(rowToTrack)
}

export async function getTracksByReleaseId(releaseId: string, lockIn?: PoolClient): Promise<Track[]> {
  const sql = "SELECT * FROM tracks WHERE release_id = ? ORDER BY track_order ASC, created_at ASC, id ASC"
  const rows = lockIn
    ? await clientQuery<TrackRow>(lockIn, sql + " FOR UPDATE", [releaseId])
    : await query<TrackRow>(sql, [releaseId])
  return rows.map(rowToTrack)
}

export async function updateTracksByAlbumId(
  albumId: string,
  partial: {
    catalogNumber?: string | null
    upc?: string | null
    platformLinks?: PlatformLinks
    status?: TrackStatus
    moderationNote?: string | null
  }
): Promise<Track[]> {
  return withTransaction(async client => {
    const album = await queryOne<{ user_id: string; smartlink_slug: string | null }>(
      "SELECT user_id, smartlink_slug FROM albums WHERE id = ?", [albumId], client,
    )
    if (!album) return []
    const refundOwner = partial.status === "rejected"
      ? await getCabinetUserByEmail(album.user_id, { includeDisabled: true, lockIn: client })
      : null
    const tracks = await getTracksByAlbumId(albumId, client)
    if (!tracks.length) return []
    if (tracks.some(track => track.userId.toLowerCase() !== album.user_id.toLowerCase())) {
      throw new Error("Владелец трека изменился")
    }

    // Старая публичная страница читает ссылки с альбома. Меняем только явно
    // переданные площадки под теми же блокировками, что и у треков.
    if (partial.platformLinks && Object.keys(partial.platformLinks).length) {
      const current = await queryOne<{ platform_links: string | null }>(
        `SELECT platform_links FROM albums WHERE id = ? AND LOWER(user_id) = LOWER(?)
           AND NULLIF(trim(smartlink_slug), '') IS NOT NULL FOR UPDATE`, [albumId, album.user_id], client,
      )
      if (current) {
        const links = mergePartialPlatformLinks(parsePlatformLinks(current.platform_links), partial.platformLinks)
        const count = await clientExecute(client,
          "UPDATE albums SET platform_links = ?, updated_at = NOW() WHERE id = ?",
          [JSON.stringify(links), albumId])
        if (count !== 1) throw new Error("Не удалось обновить ссылки альбома")
      }
    }

    const updated: Track[] = []
    for (const track of tracks) {
      const patch = partial.platformLinks === undefined ? partial : {
        ...partial, platformLinks: mergePartialPlatformLinks(track.platformLinks, partial.platformLinks),
      }
      const next = await updateLockedTrack(client, track, patch, {
        refundOwner, hasAlbumLink: Boolean(album.smartlink_slug?.trim()),
      })
      if (!next) throw new Error("Не удалось обновить весь альбом")
      updated.push(next)
    }
    return updated
  })
}

function hasAnyPlatformLink(links?: PlatformLinks): boolean {
  if (!links) return false
  const values = Object.values(links) as (string | undefined)[]
  return values.some((v) => typeof v === "string" && v.trim().length > 0)
}

export { generateUniqueSmartlinkSlug }

export type CreateTrackInput = Omit<
  Track,
  | "id"
  | "createdAt"
  | "updatedAt"
  | "needsAiCover"
  | "fixPackCreditsCharged"
  | "streamingScope"
  | "hasExplicitLanguage"
  | "lyricsLanguage"
  | "lyricsMatchConfirmed"
  | "aiLabeling"
  | "trackVersion"
> & {
  needsAiCover?: boolean
  fixPackCreditsCharged?: boolean
  streamingScope?: TrackStreamingScope
  hasExplicitLanguage?: boolean | null
  lyricsLanguage?: string
  lyricsMatchConfirmed?: boolean
  aiLabeling?: TrackAiLabeling | null
  trackVersion?: string
}

export async function createTrack(data: CreateTrackInput, client?: PoolClient): Promise<Track> {
  const now = new Date().toISOString()
  const track: Track = {
    ...data,
    needsAiCover: data.needsAiCover ?? false,
    transferFromOtherDistributor: data.transferFromOtherDistributor ?? false,
    hasExplicitLanguage: data.hasExplicitLanguage ?? null,
    lyricsLanguage: data.lyricsLanguage ?? "",
    lyricsMatchConfirmed: data.lyricsMatchConfirmed === true,
    aiLabeling: data.aiLabeling ?? null,
    trackVersion: data.trackVersion ?? "",
    streamingScope: data.streamingScope ?? "all",
    fixPackCreditsCharged: data.fixPackCreditsCharged ?? false,
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  }

  const insert = client ? clientExecute.bind(null, client) : execute
  const inserted = await insert(
    `
    INSERT INTO tracks (id, user_id, album_id, release_id, track_order, track_name, track_version, artist_name, label_name, genre, mood, short_description, lyrics_text, lyrics_language, lyrics_match_confirmed, music_author, lyrics_author, music_rights, music_ai_service, lyrics_rights, performance_rights, is_instrumental, has_explicit_language, backing_author, tiktok_sound_start_sec, cover_path, audio_path, status, release_date, moderation_note, moderation_notes_json, catalog_number, upc, isrc, transfer_from_other_distributor, previous_distributor, original_release_date, streaming_scope, smartlink_slug, platform_links, needs_ai_cover, fix_pack_credits_charged, ai_labeling_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    [
      track.id,
      track.userId,
      track.albumId ?? null,
      track.releaseId ?? null,
      track.trackOrder ?? 0,
      track.trackName,
      track.trackVersion || null,
      track.artistName,
      track.labelName,
      track.genre,
      track.mood ?? null,
      track.shortDescription ?? null,
      track.lyricsText ?? null,
      track.lyricsLanguage ?? null,
      track.lyricsMatchConfirmed,
      track.musicAuthor ?? null,
      track.lyricsAuthor ?? null,
      track.musicRights ?? null,
      track.musicAiService ?? null,
      track.lyricsRights ?? null,
      track.performanceRights ?? null,
      track.isInstrumental,
      track.hasExplicitLanguage,
      track.backingAuthor ?? null,
      track.tiktokSoundStartSec ?? null,
      track.coverPath,
      track.audioPath,
      track.status,
      track.releaseDate ?? null,
      track.moderationNote ?? null,
      serializeModerationNotesHistory(track.moderationNotesHistory ?? []),
      track.catalogNumber ?? null,
      track.upc ?? null,
      track.isrc ?? null,
      track.transferFromOtherDistributor,
      track.previousDistributor ?? null,
      track.originalReleaseDate ?? null,
      track.streamingScope,
      track.smartlinkSlug ?? null,
      track.platformLinks ? JSON.stringify(track.platformLinks) : null,
      track.needsAiCover,
      track.fixPackCreditsCharged,
      track.aiLabeling ? JSON.stringify(track.aiLabeling) : null,
      track.createdAt,
      track.updatedAt,
    ]
  )
  if (inserted !== 1) throw new Error("Не удалось создать трек")

  if (process.env.NODE_ENV === "development") {
    console.log("[tracks] Created track", { id: track.id, userId: track.userId, trackName: track.trackName })
  }

  return track
}

export async function updateTrack(
  id: string,
  partial: Partial<Omit<Track, "id" | "createdAt" | "fixPackCreditsCharged">>,
  expectedUpdatedAt?: string,
): Promise<Track | null> {
  return withTransaction(async client => {
    // Как при отправке релиза, сначала блокируем владельца, затем трек.
    let refundOwner: CabinetUser | null = null
    if (partial.status === "rejected") {
      const owner = await queryOne<{ user_id: string }>("SELECT user_id FROM tracks WHERE id = ?", [id], client)
      if (!owner) return null
      refundOwner = await getCabinetUserByEmail(owner.user_id, { includeDisabled: true, lockIn: client })
    }
    const current = await getTrackById(id, client)
    if (!current) return null
    return updateLockedTrack(client, current, partial, { expectedUpdatedAt, refundOwner })
  })
}

/** current прочитан в этой же транзакции с FOR UPDATE. */
export async function updateLockedTrack(
  client: PoolClient,
  current: Track,
  partial: Partial<Omit<Track, "id" | "createdAt">>,
  { expectedUpdatedAt, refundOwner, hasAlbumLink }: {
    expectedUpdatedAt?: string
    refundOwner?: CabinetUser | null
    hasAlbumLink?: boolean
  } = {}
): Promise<Track | null> {
  const id = current.id
  const rejected = partial.status === "rejected" && current.status !== "rejected"
  if (rejected && current.fixPackCreditsCharged) {
    if (!refundOwner || refundOwner.email.toLowerCase() !== current.userId.toLowerCase()) {
      throw new Error("Не удалось определить владельца слота Fix")
    }
    partial = { ...partial, fixPackCreditsCharged: false }
  }

  const hasIncomingSmartlinkSlug = Object.prototype.hasOwnProperty.call(partial, "smartlinkSlug")
  const incomingSmartlinkSlug = hasIncomingSmartlinkSlug
    ? typeof partial.smartlinkSlug === "string"
      ? partial.smartlinkSlug.trim()
      : ""
    : undefined

  let smartlinkSlug =
    hasIncomingSmartlinkSlug && incomingSmartlinkSlug !== undefined
      ? incomingSmartlinkSlug || undefined
      : current.smartlinkSlug

  const nextPlatformLinks = partial.platformLinks ?? current.platformLinks
  const shouldAutoGenerateSmartlink =
    !smartlinkSlug &&
    (hasAnyPlatformLink(nextPlatformLinks) ||
      ((partial.status ?? current.status) === "released" && hasAnyPlatformLink(current.platformLinks)))

  // Сериализуем выдачу первого адреса для разных треков одного альбома.
  // Отдельные адреса, выданные до объединения, остаются рабочими.
  const firstExplicitSlug = incomingSmartlinkSlug && !current.smartlinkSlug
  const group = current.releaseId || current.albumId
  let linkedTrack = false
  if (group && (firstExplicitSlug || shouldAutoGenerateSmartlink)) {
    await queryOne("SELECT pg_advisory_xact_lock(706156, hashtext(?))", [group], client)
    linkedTrack = !!await queryOne(
      `SELECT 1 FROM tracks WHERE ${current.releaseId ? "release_id" : "album_id"} = ?
       AND id <> ? AND LOWER(user_id) = LOWER(?) AND NULLIF(trim(smartlink_slug), '') IS NOT NULL LIMIT 1`,
      [group, current.id, current.userId], client,
    )
    if (firstExplicitSlug && linkedTrack && expectedUpdatedAt) return null
  }

  if (shouldAutoGenerateSmartlink && !linkedTrack) {
    // Обычное обновление метаданных не должно создавать конкурирующий адрес
    // у каждого трека старого альбома. Явно заданный адрес трека сохраняется.
    const linkedAlbum = hasAlbumLink ?? (current.albumId && await queryOne(
      `SELECT 1 FROM albums WHERE id = ? AND LOWER(user_id) = LOWER(?)
       AND NULLIF(trim(smartlink_slug), '') IS NOT NULL`, [current.albumId, current.userId], client,
    ))
    if (!linkedAlbum && !await findActiveImportId(current, client)) smartlinkSlug = await generateUniqueSmartlinkSlug(client)
  }

  const lyricsChanged =
    partial.lyricsText !== undefined && partial.lyricsText !== current.lyricsText
  const becameInstrumental =
    partial.isInstrumental === true && current.isInstrumental !== true

  const updated: Track = {
    ...current,
    ...partial,
    smartlinkSlug,
    lyricsMatchConfirmed:
      becameInstrumental || (lyricsChanged && partial.lyricsMatchConfirmed === undefined)
        ? false
        : partial.lyricsMatchConfirmed !== undefined
          ? partial.lyricsMatchConfirmed === true
          : current.lyricsMatchConfirmed === true,
    updatedAt: new Date().toISOString(),
  }

  const row = await queryOne<TrackRow>(
    `
    UPDATE tracks SET user_id = ?, album_id = ?, release_id = ?, track_order = ?, track_name = ?, track_version = ?, artist_name = ?, label_name = ?, genre = ?, mood = ?, short_description = ?, lyrics_text = ?, lyrics_language = ?, lyrics_match_confirmed = ?, music_author = ?, lyrics_author = ?, music_rights = ?, music_ai_service = ?, lyrics_rights = ?, performance_rights = ?, is_instrumental = ?, has_explicit_language = ?, backing_author = ?, tiktok_sound_start_sec = ?, cover_path = ?, audio_path = ?, status = ?, release_date = ?, moderation_note = ?, moderation_notes_json = ?, catalog_number = ?, upc = ?, isrc = ?, transfer_from_other_distributor = ?, previous_distributor = ?, original_release_date = ?, streaming_scope = ?, smartlink_slug = ?, platform_links = ?, smartlink_theme = ?, smartlink_public = COALESCE(?, smartlink_public), needs_ai_cover = ?, fix_pack_credits_charged = ?, ai_labeling_json = ?, ai_analysis_text = ?, updated_at = ?
    WHERE id = ?${expectedUpdatedAt ? " AND date_trunc('milliseconds', updated_at) = ?::timestamptz" : ""}
    RETURNING *
  `,
    [
      updated.userId,
      updated.albumId ?? null,
      updated.releaseId ?? null,
      updated.trackOrder ?? 0,
      updated.trackName,
      updated.trackVersion || null,
      updated.artistName,
      updated.labelName,
      updated.genre,
      updated.mood ?? null,
      updated.shortDescription ?? null,
      updated.lyricsText ?? null,
      updated.lyricsLanguage ?? null,
      updated.lyricsMatchConfirmed,
      updated.musicAuthor ?? null,
      updated.lyricsAuthor ?? null,
      updated.musicRights ?? null,
      updated.musicAiService ?? null,
      updated.lyricsRights ?? null,
      updated.performanceRights ?? null,
      updated.isInstrumental,
      updated.hasExplicitLanguage,
      updated.backingAuthor ?? null,
      updated.tiktokSoundStartSec ?? null,
      updated.coverPath,
      updated.audioPath,
      updated.status,
      updated.releaseDate ?? null,
      updated.moderationNote ?? null,
      serializeModerationNotesHistory(updated.moderationNotesHistory ?? []),
      updated.catalogNumber ?? null,
      updated.upc ?? null,
      updated.isrc ?? null,
      updated.transferFromOtherDistributor,
      updated.previousDistributor ?? null,
      updated.originalReleaseDate ?? null,
      updated.streamingScope,
      updated.smartlinkSlug ?? null,
      updated.platformLinks ? JSON.stringify(updated.platformLinks) : null,
      updated.smartlinkTheme ? serializeSmartlinkTheme(updated.smartlinkTheme) : null,
      partial.smartlinkPublic ?? null,
      updated.needsAiCover,
      updated.fixPackCreditsCharged,
      updated.aiLabeling ? JSON.stringify(updated.aiLabeling) : null,
      updated.aiAnalysisText?.trim() ? updated.aiAnalysisText.trim() : null,
      updated.updatedAt,
      id,
      ...(expectedUpdatedAt ? [expectedUpdatedAt] : []),
    ], client
  )
  if (!row) return null
  if (rejected && current.fixPackCreditsCharged && refundOwner && shouldDeductFixPackCreditsOnUpload(refundOwner)) {
    await returnFixPackCredits(client, refundOwner.id, 1)
  }

  if (process.env.NODE_ENV === "development") {
    console.log("[tracks] Updated track", { id: updated.id, status: updated.status })
  }

  return rowToTrack(row)
}

type DeletedTrackFiles = Pick<TrackRow, "audio_path" | "cover_path" | "release_id" | "album_id">

export function getUnownedTrackFileCandidates(deleted: DeletedTrackFiles): string[] {
  const paths = [deleted.audio_path]
  if (!deleted.release_id && !deleted.album_id && deleted.cover_path.trim()) paths.push(deleted.cover_path)
  return paths.filter(Boolean)
}

// Если диск пропал, откатываем удаление записи и возврат слота вместе.
// Старые установки хранят абсолютные пути вне текущего корня загрузок.
async function checkTrackStorage(rows: DeletedTrackFiles[]) {
  const directories = new Set(rows.flatMap(getUnownedTrackFileCandidates).map(file => path.dirname(file)))
  if (!directories.size) return
  await getUploadsBasePath()
  for (const dir of directories) {
    if (!(await fs.stat(dir)).isDirectory()) throw new Error("Track storage is unavailable")
    await fs.access(dir, fs.constants.W_OK | fs.constants.X_OK)
  }
}

/** Владелец и редактируемый релиз заблокированы. При удалении всего черновика
 * возвращаем только занятые слоты, включая треки после отзыва с модерации. */
export async function deleteLockedReleaseTracks(
  client: PoolClient, releaseId: string, owner: CabinetUser, trackId?: string
) {
  const deleted = await clientQuery<DeletedTrackFiles & { fix_pack_credits_charged: boolean }>(client,
    `DELETE FROM tracks WHERE release_id = ? AND LOWER(user_id) = LOWER(?)
     AND status IN ('draft', 'upload_pending', 'rejected')${trackId === undefined ? "" : " AND id = ?"}
     RETURNING audio_path, cover_path, release_id, album_id, fix_pack_credits_charged`,
    trackId === undefined ? [releaseId, owner.email] : [releaseId, owner.email, trackId])
  await checkTrackStorage(deleted)
  const charged = deleted.filter(track => track.fix_pack_credits_charged).length
  if (charged && shouldDeductFixPackCreditsOnUpload(owner)) await returnFixPackCredits(client, owner.id, charged)
  return deleted
}

async function deleteEditableTrack(id: string, releaseId: string) {
  return withTransaction(async client => {
    const release = await queryOne<{ user_id: string }>("SELECT user_id FROM releases WHERE id = ?", [releaseId], client)
    if (!release) return
    const owner = await getCabinetUserByEmail(release.user_id, { includeDisabled: true, lockIn: client })
    const editable = await queryOne(
      `SELECT id FROM releases WHERE id = ? AND user_id = ?
       AND status IN ('draft', 'awaiting_payment', 'upload_pending', 'rejected') FOR UPDATE`,
      [releaseId, release.user_id], client)
    if (!editable || !owner) return
    return (await deleteLockedReleaseTracks(client, releaseId, owner, id))[0]
  })
}

export async function deleteTrack(id: string, editableReleaseId?: string): Promise<boolean> {
  const deleted = editableReleaseId
    ? await deleteEditableTrack(id, editableReleaseId)
    : await withTransaction(async client => {
        const row = await queryOne<DeletedTrackFiles>(
          "DELETE FROM tracks WHERE id = ? RETURNING audio_path, cover_path, release_id, album_id", [id], client
        )
        if (row) await checkTrackStorage([row])
        return row
      })
  if (!deleted) return false

  // Файлы чистим только после успешного DELETE. Обложкой релиза или альбома
  // владеет родитель, в том числе до создания album_id в мастере.
  for (const file of getUnownedTrackFileCandidates(deleted)) await removeUnreferencedMedia(file, id)
  return true
}

export async function removeUnreferencedMedia(file: string, id: string): Promise<void> {
  if (!file.trim()) return
  try {
    const referenced = await queryOne(
      `SELECT 1 FROM tracks WHERE audio_path = ? OR cover_path = ?
       UNION ALL SELECT 1 FROM releases WHERE cover_path = ?
       UNION ALL SELECT 1 FROM albums WHERE cover_path = ?
       UNION ALL SELECT 1 FROM smartlinks WHERE preview_audio_path = ? OR cover_path = ? LIMIT 1`,
      [file, file, file, file, file, file]
    )
    if (!referenced) await fs.unlink(file)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== "ENOENT") console.error("[tracks] File cleanup failed", { id, code })
  }
}
