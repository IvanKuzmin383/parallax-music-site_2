import path from "path"
import { promises as fs } from "fs"
import crypto from "crypto"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import {
  assertFixPackCreditsAvailable,
} from "@/lib/fix-pack-credits"
import { getLegacyDraftPricing, legacyDateError } from "@/lib/legacy-draft-pricing"
import {
  getUploadDraftById,
  getUploadDraftsDir,
  removeUploadDraftFiles,
  type UploadDraft,
} from "@/lib/upload-drafts"
import { validateCabinetCoverImageFromFilePath } from "@/lib/cabinet-cover-validation"
import { getAudioDir, getCoversDir, type CreateTrackInput, type Track } from "@/lib/tracks"
import type { NewTrackFile } from "@/lib/new-track-files"
import { GENRES, TRACK_MOODS, normalizeStreamingScope } from "@/lib/track-constants"
import type { Album } from "@/lib/albums"
import { applySharedAlbumCover, buildAlbumCoverAbsolutePath } from "@/lib/album-cover-sync"
import { applySharedAlbumReleaseDate } from "@/lib/album-release-date-sync"
import { validateWavFormatFromFilePath } from "@/lib/node-wav-validation"
import { getEffectiveReleaseLabelName } from "@/lib/release-label"
import { parseTiktokSoundStartSec } from "@/lib/tiktok-sound-start"
import { validateReleaseDateYyyyMmDd } from "@/lib/release-date-validation"
import { withTransaction } from "@/lib/database"
import { tryRecordLicenseAcceptanceForTrack } from "@/lib/legal-acceptance"
import {
  checkLegacyDraftArtists, isPendingLegacyTrack, resubmitLegacyTrackFiles, resubmitLegacyTracks, submitNewLegacyTracks,
} from "@/lib/legacy-track-submission"

export type FinalizeUploadDraftContext = {
  clientIp?: string | null
  userAgent?: string | null
}

function countFixPackCreditsNeededForDraft(draft: UploadDraft, source: Track | null, tracks?: Track[]): number {
  const payload = draft.payload
  if (draft.kind === "album") {
    if (tracks) {
      return tracks.filter((t) => isPendingLegacyTrack(t) && !t.fixPackCreditsCharged).length
    }
    const tracksRaw = Array.isArray(payload.albumTracks) ? payload.albumTracks : []
    return tracksRaw.length
  }
  return source?.fixPackCreditsCharged ? 0 : 1
}

async function logLicenseAcceptancesForTracks(
  tracks: Track[],
  context?: FinalizeUploadDraftContext,
  options?: { occurredAtIso?: string }
): Promise<void> {
  if (tracks.length === 0) return
  try {
    await withTransaction(async (client) => {
      for (const t of tracks) {
        await tryRecordLicenseAcceptanceForTrack(client, {
          userEmail: t.userId,
          trackId: t.id,
          occurredAtIso: options?.occurredAtIso ?? t.createdAt,
          clientIp: context?.clientIp ?? null,
          userAgent: context?.userAgent ?? null,
        })
      }
    })
  } catch (legalErr) {
    console.error("[upload-draft-finalize] legal acceptance log failed:", legalErr)
  }
}

function readSingleTrackTransferFromPayload(payload: {
  transferFromOtherDistributor?: unknown
  transferUpc?: unknown
  transferIsrc?: unknown
  previousDistributor?: unknown
  originalReleaseDate?: unknown
}):
  | {
      ok: true
      transfer: boolean
      upc: string | null
      isrc: string | null
      previousDistributor: string | null
      originalReleaseDate: string | null
    }
  | { ok: false; error: string } {
  const transfer = Boolean(payload.transferFromOtherDistributor)
  const upc = `${payload.transferUpc ?? ""}`.trim()
  const isrc = `${payload.transferIsrc ?? ""}`.trim()
  const previousDistributor = `${payload.previousDistributor ?? ""}`.trim()
  const originalReleaseDateRaw = `${payload.originalReleaseDate ?? ""}`.trim().slice(0, 10)
  if (upc.length > 32) return { ok: false, error: "UPC не длиннее 32 символов" }
  if (isrc.length > 32) return { ok: false, error: "ISRC не длиннее 32 символов" }
  if (previousDistributor.length > 100) {
    return { ok: false, error: "Название дистрибьютора не длиннее 100 символов" }
  }
  if (transfer && previousDistributor.length < 2) {
    return { ok: false, error: "Укажите предыдущего дистрибьютора" }
  }
  if (transfer && !/^\d{4}-\d{2}-\d{2}$/.test(originalReleaseDateRaw)) {
    return { ok: false, error: "Укажите оригинальную дату релиза" }
  }
  return {
    ok: true,
    transfer,
    upc: upc || null,
    isrc: isrc || null,
    previousDistributor: transfer ? previousDistributor : null,
    originalReleaseDate: transfer ? originalReleaseDateRaw : null,
  }
}

type AlbumDraftTrackPayload = {
  tempId?: string
  trackName?: string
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
  tiktokSoundStartSec?: number | null
  streamingScope?: string
  isrc?: string
  audioRelPath?: string
}

export type FinalizeUploadDraftResult =
  | {
      ok: true
      draft: UploadDraft
      track?: Track
      tracks?: Track[]
      album?: Album
      albumId?: string
    }
  | { ok: false; error: string; status: number }

/**
 * Создаёт трек(и) из черновика и переводит черновик в finalized - та же логика, что POST finalize в кабинете.
 * Владелец треков - `draft.userId` (email кабинета).
 */
export async function finalizeUploadDraftCore(
  draft: UploadDraft,
  context?: FinalizeUploadDraftContext
): Promise<FinalizeUploadDraftResult> {
  if (draft.status === "finalized") {
    const current = await getUploadDraftById(draft.id)
    return { ok: true, draft: current ?? draft }
  }

  const ownerEmail = draft.userId

  const cabinetUser = await getCabinetUserByEmail(ownerEmail)
  if (!cabinetUser) {
    return { ok: false, error: "Пользователь не найден", status: 404 }
  }
  const pricing = await getLegacyDraftPricing(draft, cabinetUser.id)
  if (!pricing.ok) return pricing
  if (pricing.quote.amountRub > 0) {
    return { ok: false, error: "Сначала оплатите выбранные услуги", status: 400 }
  }
  if (pricing.source || pricing.album?.tracks.some(isPendingLegacyTrack)) {
    const error = legacyDateError(pricing.releaseDate, pricing.quote.dateRetained)
    if (error) return { ok: false, error, status: 400 }
  }
  const creditsNeeded = countFixPackCreditsNeededForDraft(draft, pricing.source, pricing.album?.tracks)
  const creditsGate = assertFixPackCreditsAvailable(cabinetUser, creditsNeeded)
  if (!creditsGate.ok) {
    return { ok: false, error: creditsGate.error, status: 403 }
  }
  const blocked = await checkLegacyDraftArtists(cabinetUser, draft, pricing.source, pricing.album?.tracks)
  if (blocked) return blocked

  const audioDir = await getAudioDir()
  const coversDir = await getCoversDir()
  const draftsDir = await getUploadDraftsDir()
  const payload = draft.payload

  const readAndValidateSingleDraftAudio = async (): Promise<{ absPath: string }> => {
    const absPath = path.join(draftsDir, draft.audioRelPath!)
    try {
      await fs.access(absPath)
    } catch {
      throw new Error("Файл аудио в черновике не найден")
    }
    const wavError = await validateWavFormatFromFilePath(absPath)
    if (wavError) {
      throw new Error(wavError)
    }
    return { absPath }
  }

  if (draft.kind === "album") {
    if (draft.albumId && pricing.album) {
      const { tracks } = pricing.album
      if (tracks.some(isPendingLegacyTrack) && pricing.releaseDate) {
        try {
          await applySharedAlbumReleaseDate({ albumId: draft.albumId, releaseDate: pricing.releaseDate })
        } catch (error) {
          console.error("[finalize] album release date sync failed:", error)
          return {
            ok: false,
            error: "Не удалось обновить дату релиза альбома у всех треков",
            status: 500,
          }
        }
      }

      const submitted = await resubmitLegacyTracks(cabinetUser, { albumId: draft.albumId, tracks, draft })
      if (!submitted.ok) return submitted
      await logLicenseAcceptancesForTracks(submitted.tracks, context, { occurredAtIso: new Date().toISOString() })
      await removeUploadDraftFiles(draft)
      return { ok: true, draft: submitted.draft!, albumId: draft.albumId }
    }

    const albumTitle = `${payload.albumTitle ?? ""}`.trim()
    const albumArtistName = `${payload.albumArtistName ?? ""}`.trim()
    const releaseDate =
      typeof payload.releaseDate === "string" && payload.releaseDate.trim().length > 0
        ? payload.releaseDate.trim()
        : undefined

    const releaseDateError = validateReleaseDateYyyyMmDd(releaseDate)
    if (releaseDateError) {
      return { ok: false, error: releaseDateError, status: 400 }
    }

    const tracksRaw = Array.isArray(payload.albumTracks)
      ? (payload.albumTracks as AlbumDraftTrackPayload[])
      : []

    if (!albumTitle || !albumArtistName || tracksRaw.length < 2) {
      return { ok: false, error: "Черновик альбома содержит неполные данные", status: 400 }
    }

    const albumUpc = `${payload.transferUpc ?? ""}`.trim()
    const albumTransfer = Boolean(payload.transferFromOtherDistributor)
    const previousDistributor = `${payload.previousDistributor ?? ""}`.trim()
    const originalReleaseDateRaw = `${payload.originalReleaseDate ?? ""}`.trim().slice(0, 10)
    if (albumUpc.length > 32) {
      return { ok: false, error: "UPC не длиннее 32 символов", status: 400 }
    }
    if (previousDistributor.length > 100) {
      return { ok: false, error: "Название дистрибьютора не длиннее 100 символов", status: 400 }
    }
    if (albumTransfer && previousDistributor.length < 2) {
      return { ok: false, error: "Укажите предыдущего дистрибьютора", status: 400 }
    }
    if (albumTransfer && !/^\d{4}-\d{2}-\d{2}$/.test(originalReleaseDateRaw)) {
      return { ok: false, error: "Укажите оригинальную дату релиза", status: 400 }
    }
    for (const t of tracksRaw) {
      const isrc = `${t.isrc ?? ""}`.trim()
      if (isrc.length > 32) {
        return { ok: false, error: "ISRC не длиннее 32 символов", status: 400 }
      }
    }

    const releaseLabelName = getEffectiveReleaseLabelName(payload.labelName, cabinetUser.subscriptionName)

    const musicRightsAllowed = [
      "Музыка написана мной. Есть проект",
      "Сгенерирована в ИИ (платно)",
      "Сгенерирована в ИИ (бесплатно)",
      "Купил музыку. Есть договор/чек",
      "Скачал в интернете бесплатно",
    ]
    const lyricsRightsAllowed = [
      "Являюсь автором текста",
      "Является общественным достоянием",
      "Текст сгенерирован ИИ",
      "Купил текст. Есть договор/чек",
      "Скачал в интернете бесплатно",
    ]
    const performanceRightsAllowed = [
      "Являюсь исполнителем песни",
      "Исполнитель ИИ",
      "Исполнитель другой человек. Являюсь правообладалетелем",
    ]

    for (let i = 0; i < tracksRaw.length; i++) {
      const t = tracksRaw[i]
      const title = `${t.trackName ?? ""}`.trim()
      const genre = `${t.genre ?? ""}`.trim()
      const mood = `${t.mood ?? ""}`.trim()
      const label = title || `Трек ${i + 1}`
      if (!title || !GENRES.includes(genre as (typeof GENRES)[number])) {
        return { ok: false, error: `Укажите название и жанр для "${label}"`, status: 400 }
      }
      if (!TRACK_MOODS.includes(mood as (typeof TRACK_MOODS)[number])) {
        return { ok: false, error: `Выберите настроение для "${label}"`, status: 400 }
      }
      if ((`${t.shortDescription ?? ""}`).trim().length < 2) {
        return { ok: false, error: `Заполните краткое описание для "${label}"`, status: 400 }
      }
      if (!musicRightsAllowed.includes(`${t.musicRights ?? ""}`.trim())) {
        return { ok: false, error: `Выберите права на музыку для "${label}"`, status: 400 }
      }
      const isInstrumental = Boolean(t.isInstrumental)
      if (!isInstrumental) {
        if (!lyricsRightsAllowed.includes(`${t.lyricsRights ?? ""}`.trim())) {
          return { ok: false, error: `Выберите права на текст для "${label}"`, status: 400 }
        }
        if (!performanceRightsAllowed.includes(`${t.performanceRights ?? ""}`.trim())) {
          return { ok: false, error: `Выберите права на исполнение для "${label}"`, status: 400 }
        }
      }
      if (!t.audioRelPath) {
        return { ok: false, error: `Добавьте аудио WAV для "${label}"`, status: 400 }
      }
    }

    if (!draft.coverRelPath && !Boolean(payload.addons?.trackCover?.enabled)) {
      return {
        ok: false,
        error: "Загрузите обложку альбома или включите услугу 'Обложка для релиза'",
        status: 400,
      }
    }

    const files: NewTrackFile[] = []
    let coverPath = ""
    if (draft.coverRelPath) {
      const coverSrc = path.join(draftsDir, draft.coverRelPath)
      let coverStat: { size: number }
      try {
        coverStat = await fs.stat(coverSrc)
      } catch {
        return { ok: false, error: "Файл обложки в черновике не найден", status: 400 }
      }
      const coverExt = path.extname(draft.coverRelPath).replace(".", "").toLowerCase() || "jpg"
      const coverError = await validateCabinetCoverImageFromFilePath(coverSrc, coverExt, coverStat.size)
      if (coverError) return { ok: false, error: coverError, status: 400 }
      const albumCoverId = crypto.randomUUID()
      coverPath = path.join(coversDir, `album-${albumCoverId}.${coverExt}`)
      files.push({ source: coverSrc, destination: coverPath })
    }

    const preparedTracks: {
      meta: AlbumDraftTrackPayload
      draftAudioAbs: string
    }[] = []
    for (const t of tracksRaw) {
      const audioRelPath = t.audioRelPath!
      const draftAudioAbs = path.join(draftsDir, audioRelPath)
      try {
        await fs.access(draftAudioAbs)
      } catch {
        return {
          ok: false,
          error: `Файл аудио "${`${t.trackName ?? "Без названия"}`.trim()}" в черновике не найден`,
          status: 400,
        }
      }
      const wavError = await validateWavFormatFromFilePath(draftAudioAbs)
      if (wavError) {
        return {
          ok: false,
          error: `Трек "${`${t.trackName ?? "Без названия"}`.trim()}": ${wavError}`,
          status: 400,
        }
      }
      preparedTracks.push({ meta: t, draftAudioAbs })
    }

    const albumInput = {
      userId: ownerEmail,
      title: albumTitle,
      artistName: albumArtistName,
      labelName: releaseLabelName,
      coverPath,
      releaseDate,
    }

    const inputs: CreateTrackInput[] = []
    for (const prepared of preparedTracks) {
      const t = prepared.meta

      const trackId = crypto.randomUUID()
      const audioPath = path.join(audioDir, `${trackId}.wav`)
      files.push({ source: prepared.draftAudioAbs, destination: audioPath })

      const safeMood = TRACK_MOODS.includes((`${t.mood ?? ""}`.trim() as (typeof TRACK_MOODS)[number]))
        ? (`${t.mood ?? ""}`.trim() as (typeof TRACK_MOODS)[number])
        : TRACK_MOODS[0]

      inputs.push({
        userId: ownerEmail,
        trackName: `${t.trackName ?? ""}`.trim(),
        artistName: albumArtistName,
        labelName: releaseLabelName,
        genre: `${t.genre ?? ""}`.trim() as (typeof GENRES)[number],
        mood: safeMood,
        shortDescription: `${t.shortDescription ?? ""}`,
        lyricsText: `${t.lyricsText ?? ""}`,
        lyricsAuthor: `${t.lyricsAuthor ?? ""}`,
        musicAuthor: `${t.musicAuthor ?? ""}`,
        musicRights: `${t.musicRights ?? ""}`,
        musicAiService: `${t.musicAiService ?? ""}`,
        lyricsRights: Boolean(t.isInstrumental) ? "" : `${t.lyricsRights ?? ""}`,
        performanceRights: Boolean(t.isInstrumental) ? "" : `${t.performanceRights ?? ""}`,
        isInstrumental: Boolean(t.isInstrumental),
        backingAuthor: `${t.backingAuthor ?? ""}`,
        tiktokSoundStartSec: parseTiktokSoundStartSec(t.tiktokSoundStartSec),
        streamingScope: normalizeStreamingScope(t.streamingScope),
        coverPath,
        audioPath,
        status: "on_moderation",
        releaseDate,
        upc: albumUpc || undefined,
        isrc: `${t.isrc ?? ""}`.trim() || undefined,
        transferFromOtherDistributor: albumTransfer,
        previousDistributor: albumTransfer ? previousDistributor : undefined,
        originalReleaseDate: albumTransfer ? originalReleaseDateRaw : undefined,
      })
    }

    const submitted = await submitNewLegacyTracks(cabinetUser, draft, inputs, albumInput, files)
    if (!submitted.ok) return submitted
    await logLicenseAcceptancesForTracks(submitted.tracks, context)
    await removeUploadDraftFiles(draft)
    return submitted
  }

  const trackName = `${payload.trackName ?? ""}`.trim()
  const artistName = `${payload.artistName ?? ""}`.trim()
  const genre = `${payload.genre ?? ""}`.trim()
  const mood = `${payload.mood ?? ""}`.trim()
  if (!trackName || !artistName || !GENRES.includes(genre as (typeof GENRES)[number])) {
    return { ok: false, error: "Черновик содержит неполные данные трека", status: 400 }
  }
  const user = cabinetUser
  const releaseLabelName = getEffectiveReleaseLabelName(payload.labelName, user.subscriptionName)

  if (!draft.coverRelPath && !Boolean(payload.requestAiCover)) {
    return {
      ok: false,
      error: "Добавьте обложку в черновик или отметьте заказ AI-обложки",
      status: 400,
    }
  }

  const safeMood = TRACK_MOODS.includes(mood as (typeof TRACK_MOODS)[number]) ? mood : TRACK_MOODS[0]
  if (!draft.audioRelPath) return { ok: false, error: "В черновике отсутствует аудио", status: 400 }

  if (pricing.source) {
    const sourceTrack = pricing.source
    let draftAudio: { absPath: string }
    try {
      draftAudio = await readAndValidateSingleDraftAudio()
    } catch (error) {
      return {
        ok: false,
        error: (error as Error).message || "Не удалось проверить аудио черновика",
        status: 400,
      }
    }
    let singleCover: { source: string; dir: string; ext: string } | undefined
    let coverPath: string | undefined
    if (draft.coverRelPath) {
      const coverSrc = path.join(draftsDir, draft.coverRelPath)
      let coverStat: { size: number }
      try {
        coverStat = await fs.stat(coverSrc)
      } catch {
        return { ok: false, error: "Файл обложки в черновике не найден", status: 400 }
      }
      const coverExt = path.extname(draft.coverRelPath).replace(".", "").toLowerCase() || "jpg"
      const coverError = await validateCabinetCoverImageFromFilePath(coverSrc, coverExt, coverStat.size)
      if (coverError) return { ok: false, error: coverError, status: 400 }

      if (sourceTrack.albumId) {
        coverPath = buildAlbumCoverAbsolutePath(coversDir, sourceTrack.albumId, coverExt)
        await fs.copyFile(coverSrc, coverPath)
        try {
          await applySharedAlbumCover({
            albumId: sourceTrack.albumId,
            newCoverPath: coverPath,
          })
        } catch (error) {
          console.error("[finalize] album cover sync failed:", error)
          return { ok: false, error: "Не удалось обновить обложку альбома у всех треков", status: 500 }
        }
      } else {
        singleCover = { source: coverSrc, dir: coversDir, ext: coverExt }
      }
    }

    const xfer = readSingleTrackTransferFromPayload(payload)
    if (!xfer.ok) {
      return { ok: false, error: xfer.error, status: 400 }
    }

    const nextReleaseDate = pricing.releaseDate
    if (sourceTrack.albumId && nextReleaseDate) {
      try {
        await applySharedAlbumReleaseDate({
          albumId: sourceTrack.albumId,
          releaseDate: nextReleaseDate,
        })
      } catch (error) {
        console.error("[finalize] album release date sync failed:", error)
        return {
          ok: false,
          error: "Не удалось обновить дату релиза альбома у всех треков",
          status: 500,
        }
      }
    }

    const changes = {
      trackName,
      artistName,
      labelName: releaseLabelName,
      genre: genre as (typeof GENRES)[number],
      mood: safeMood as (typeof TRACK_MOODS)[number],
      shortDescription: `${payload.shortDescription ?? ""}`,
      lyricsText: `${payload.lyricsText ?? ""}`,
      lyricsAuthor: `${payload.lyricsAuthor ?? ""}`,
      musicAuthor: `${payload.musicAuthor ?? ""}`,
      musicRights: `${payload.musicRights ?? ""}`,
      musicAiService: `${payload.musicAiService ?? ""}`,
      lyricsRights: `${payload.lyricsRights ?? ""}`,
      performanceRights: `${payload.performanceRights ?? ""}`,
      isInstrumental: Boolean(payload.isInstrumental),
      backingAuthor: `${payload.backingAuthor ?? ""}`,
      tiktokSoundStartSec: parseTiktokSoundStartSec(payload.tiktokSoundStartSec),
      streamingScope: normalizeStreamingScope(payload.streamingScope),
      ...(coverPath !== undefined
        ? { coverPath, needsAiCover: false }
        : {}),
      releaseDate: nextReleaseDate,
      upc: xfer.upc,
      isrc: xfer.isrc,
      transferFromOtherDistributor: xfer.transfer,
      previousDistributor: xfer.previousDistributor,
      originalReleaseDate: xfer.originalReleaseDate,
    }
    const submitted = await resubmitLegacyTrackFiles(
      user, { sourceTrack, changes, draft }, { source: draftAudio.absPath, dir: audioDir }, singleCover
    )
    if (!submitted.ok) return submitted
    await removeUploadDraftFiles(draft)
    return { ok: true, draft: submitted.draft!, track: submitted.tracks[0] }
  }

  const trackId = crypto.randomUUID()
  const audioPath = path.join(audioDir, `${trackId}.wav`)
  let draftAudio: { absPath: string }
  try {
    draftAudio = await readAndValidateSingleDraftAudio()
  } catch (error) {
    return {
      ok: false,
      error: (error as Error).message || "Не удалось проверить аудио черновика",
      status: 400,
    }
  }
  const files: NewTrackFile[] = [{ source: draftAudio.absPath, destination: audioPath }]

  let coverPath = ""
  if (draft.coverRelPath) {
    const coverSrc = path.join(draftsDir, draft.coverRelPath)
    let coverStat: { size: number }
    try {
      coverStat = await fs.stat(coverSrc)
    } catch {
      return { ok: false, error: "Файл обложки в черновике не найден", status: 400 }
    }
    const coverExt = path.extname(draft.coverRelPath).replace(".", "").toLowerCase() || "jpg"
    const coverError = await validateCabinetCoverImageFromFilePath(coverSrc, coverExt, coverStat.size)
    if (coverError) return { ok: false, error: coverError, status: 400 }
    coverPath = path.join(coversDir, `${trackId}.${coverExt}`)
    files.push({ source: coverSrc, destination: coverPath })
  }

  const xferNew = readSingleTrackTransferFromPayload(payload)
  if (!xferNew.ok) {
    return { ok: false, error: xferNew.error, status: 400 }
  }

  const submitted = await submitNewLegacyTracks(cabinetUser, draft, [{
    userId: ownerEmail,
    trackName,
    artistName,
    labelName: releaseLabelName,
    genre: genre as (typeof GENRES)[number],
    mood: safeMood as (typeof TRACK_MOODS)[number],
    shortDescription: `${payload.shortDescription ?? ""}`,
    lyricsText: `${payload.lyricsText ?? ""}`,
    lyricsAuthor: `${payload.lyricsAuthor ?? ""}`,
    musicAuthor: `${payload.musicAuthor ?? ""}`,
    musicRights: `${payload.musicRights ?? ""}`,
    musicAiService: `${payload.musicAiService ?? ""}`,
    lyricsRights: `${payload.lyricsRights ?? ""}`,
    performanceRights: `${payload.performanceRights ?? ""}`,
    isInstrumental: Boolean(payload.isInstrumental),
    backingAuthor: `${payload.backingAuthor ?? ""}`,
    tiktokSoundStartSec: parseTiktokSoundStartSec(payload.tiktokSoundStartSec),
    streamingScope: normalizeStreamingScope(payload.streamingScope),
    coverPath,
    needsAiCover: !coverPath,
    audioPath,
    status: "on_moderation",
    releaseDate: typeof payload.releaseDate === "string" ? payload.releaseDate : undefined,
    upc: xferNew.upc ?? undefined,
    isrc: xferNew.isrc ?? undefined,
    transferFromOtherDistributor: xferNew.transfer,
    previousDistributor: xferNew.previousDistributor ?? undefined,
    originalReleaseDate: xferNew.originalReleaseDate ?? undefined,
  }], undefined, files)
  if (!submitted.ok) return submitted
  await logLicenseAcceptancesForTracks(submitted.tracks, context)
  await removeUploadDraftFiles(draft)
  return { ok: true, draft: submitted.draft, track: submitted.tracks[0] }
}
