import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAdminToken, verifySession } from "@/lib/auth"
import { isAnySmartlinkSlugTaken } from "@/lib/cabinet-smartlinks"
import { prepareReleasedSmartlinkPreviews } from "@/lib/smartlink-preview-audio"
import {
  getTrackById,
  updateTrack,
  deleteTrack,
  type Track,
} from "@/lib/tracks"
import {
  applyReleaseModerationStatus,
  resolveReleaseIdForTrack,
} from "@/lib/admin-release-moderation"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { getAlbumById } from "@/lib/albums"
import { ReleaseDateConflict, updateLegacyTrackDate } from "@/lib/album-release-date-sync"
import { parseLocalDateFromYyyyMmDd } from "@/lib/release-date-validation"
import { GENRES, TRACK_MOODS, STREAMING_SCOPES } from "@/lib/track-constants"
import { DEFAULT_RELEASE_LABEL_NAME } from "@/lib/release-label"
import { mergePartialPlatformLinks } from "@/lib/smartlink-platforms"
import { archiveModerationNote } from "@/lib/moderation-note-history"

const optionalUrl = z.union([z.string().url(), z.literal("")]).optional()
const calendarDay = z.string().refine(value => parseLocalDateFromYyyyMmDd(value) !== null)

const patchBodySchema = z.object({
  trackName: z.string().min(1).max(200).optional(),
  artistName: z.string().min(1).max(200).optional(),
  labelName: z.string().max(100).optional().nullable(),
  genre: z.union([z.enum([...GENRES] as [string, ...string[]]), z.string().min(1).max(100)]).optional(),
  mood: z.union([z.enum([...TRACK_MOODS] as [string, ...string[]]), z.literal(""), z.null()]).optional(),
  shortDescription: z.string().max(5000).optional().nullable(),
  lyricsText: z.string().max(15000).optional().nullable(),
  musicAuthor: z.string().max(200).optional().nullable(),
  lyricsAuthor: z.string().max(200).optional().nullable(),
  musicRights: z.string().max(500).optional().nullable(),
  musicAiService: z.string().max(500).optional().nullable(),
  lyricsRights: z.string().max(500).optional().nullable(),
  performanceRights: z.string().max(500).optional().nullable(),
  backingAuthor: z.string().max(200).optional().nullable(),
  tiktokSoundStartSec: z
    .union([z.number().int().min(0).max(600), z.null()])
    .optional(),
  isInstrumental: z.boolean().optional(),
  status: z
    .enum([
      "upload_pending",
      "on_moderation",
      "sent_to_platforms",
      "approved_by_platforms",
      "released",
      "rejected",
      "postponed",
    ])
    .optional(),
  releaseDate: z.union([calendarDay, z.literal(""), z.null()]).optional(),
  expectedReleaseDate: calendarDay.nullable().optional(),
  moderationNote: z.string().max(1000).optional().nullable(),
  aiAnalysisText: z.string().max(20000).optional().nullable(),
  catalogNumber: z.string().max(32).optional().nullable(),
  upc: z.string().max(32).optional().nullable(),
  isrc: z.string().max(32).optional().nullable(),
  transferFromOtherDistributor: z.boolean().optional(),
  previousDistributor: z.string().max(100).optional().nullable(),
  originalReleaseDate: z
    .union([
      z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      z.literal(""),
      z.null(),
    ])
    .optional(),
  streamingScope: z.enum([...STREAMING_SCOPES] as [string, ...string[]]).optional(),
  smartlinkSlug: z.string().max(80).optional().nullable(),
  albumId: z.string().uuid().optional().nullable(),
  platformLinks: z
    .object({
      spotify: optionalUrl,
      appleMusic: optionalUrl,
      deezer: optionalUrl,
      yandex: optionalUrl,
      youtubeMusic: optionalUrl,
      vk: optionalUrl,
      sberzvuk: optionalUrl,
      kion: optionalUrl,
      amazonMusic: optionalUrl,
      odnoklassniki: optionalUrl,
      tidal: optionalUrl,
      soundcloud: optionalUrl,
      wink: optionalUrl,
      other: optionalUrl,
    })
    .optional(),
  userId: z.string().trim().email().optional(),
})

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params
  const track = await getTrackById(id)
  if (!track) {
    return NextResponse.json({ error: "Трек не найден" }, { status: 404 })
  }

  const { resolveAiAnalysisTextForTrack } = await import("@/lib/release-ai-analysis")
  const aiAnalysisText = await resolveAiAnalysisTextForTrack(track)

  return NextResponse.json({ track: { ...track, aiAnalysisText } })
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Неверный JSON" }, { status: 400 })
  }

  const parsed = patchBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Ошибка валидации", errors: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const data = parsed.data
  if (Object.keys(data).length === 0 || (data.expectedReleaseDate !== undefined && data.releaseDate === undefined)) {
    return NextResponse.json({ error: "Нет полей для обновления" }, { status: 400 })
  }

  const current = await getTrackById(id)
  if (!current) {
    return NextResponse.json({ error: "Трек не найден" }, { status: 404 })
  }

  let effectiveUserId = current.userId
  if (data.userId !== undefined) {
    const cabinetUser = await getCabinetUserByEmail(data.userId)
    if (!cabinetUser) {
      return NextResponse.json(
        { error: "Пользователь с таким email не найден в кабинете" },
        { status: 404 }
      )
    }
    effectiveUserId = cabinetUser.email
  }

  const effectiveAlbumId =
    data.albumId !== undefined ? data.albumId : current.albumId ?? null
  if (effectiveAlbumId) {
    const album = await getAlbumById(effectiveAlbumId)
    if (!album) {
      return NextResponse.json({ error: "Альбом не найден" }, { status: 404 })
    }
    if (album.userId.toLowerCase() !== effectiveUserId.toLowerCase()) {
      return NextResponse.json(
        {
          error:
            "Альбом привязан к другому пользователю. Уберите альбом в карточке или выберите альбом этого пользователя.",
        },
        { status: 400 }
      )
    }
  }

  if (data.smartlinkSlug !== undefined && data.smartlinkSlug && data.smartlinkSlug.trim()) {
    const slug = data.smartlinkSlug.trim()
    if (slug !== current.smartlinkSlug && await isAnySmartlinkSlugTaken(slug, { excludeTrackId: id })) {
      return NextResponse.json(
        { error: "Такой смартлинк уже занят" },
        { status: 409 }
      )
    }
  }

  const updatePayload: Partial<Omit<Track, "id" | "createdAt">> = {}

  if (data.trackName !== undefined) updatePayload.trackName = data.trackName.trim()
  if (data.artistName !== undefined) updatePayload.artistName = data.artistName.trim()
  if (data.labelName !== undefined) {
    const trimmed = data.labelName?.trim() ?? ""
    updatePayload.labelName = trimmed || DEFAULT_RELEASE_LABEL_NAME
  }
  if (data.genre !== undefined) updatePayload.genre = data.genre as Track["genre"]
  if (data.mood !== undefined) {
    updatePayload.mood =
      data.mood === null || data.mood === "" ? "" : (data.mood as Track["mood"])
  }
  if (data.shortDescription !== undefined) {
    updatePayload.shortDescription = data.shortDescription?.trim() ?? ""
  }
  if (data.lyricsText !== undefined) {
    updatePayload.lyricsText = data.lyricsText?.trim() ?? ""
  }
  if (data.musicAuthor !== undefined) updatePayload.musicAuthor = data.musicAuthor?.trim() ?? ""
  if (data.lyricsAuthor !== undefined) updatePayload.lyricsAuthor = data.lyricsAuthor?.trim() ?? ""
  if (data.musicRights !== undefined) updatePayload.musicRights = data.musicRights?.trim() ?? ""
  if (data.musicAiService !== undefined) updatePayload.musicAiService = data.musicAiService?.trim() ?? ""
  if (data.lyricsRights !== undefined) updatePayload.lyricsRights = data.lyricsRights?.trim() ?? ""
  if (data.performanceRights !== undefined) {
    updatePayload.performanceRights = data.performanceRights?.trim() ?? ""
  }
  if (data.backingAuthor !== undefined) updatePayload.backingAuthor = data.backingAuthor?.trim() ?? ""
  if (data.tiktokSoundStartSec !== undefined) {
    updatePayload.tiktokSoundStartSec = data.tiktokSoundStartSec
  }
  if (data.isInstrumental !== undefined) updatePayload.isInstrumental = data.isInstrumental
  // Статус/комментарий модерации для релизных треков - через sync на весь релиз ниже.
  const releaseIdForModeration = await resolveReleaseIdForTrack(current)
  const syncReleaseModeration =
    Boolean(releaseIdForModeration) &&
    (data.status !== undefined || data.moderationNote !== undefined)
  if (data.status !== undefined && !syncReleaseModeration) {
    updatePayload.status = data.status
  }
  if (data.moderationNote !== undefined && !syncReleaseModeration) {
    const nextNote =
      data.moderationNote && data.moderationNote.trim().length > 0
        ? data.moderationNote.trim()
        : null
    const prev = current.moderationNote?.trim()
    if (prev && prev !== (nextNote ?? "")) {
      updatePayload.moderationNotesHistory = archiveModerationNote(
        current.moderationNotesHistory,
        prev,
        current.status
      )
    }
    updatePayload.moderationNote = nextNote
  }
  if (data.catalogNumber !== undefined) {
    updatePayload.catalogNumber = data.catalogNumber?.trim() || null
  }
  if (data.upc !== undefined) updatePayload.upc = data.upc?.trim() || null
  if (data.isrc !== undefined) updatePayload.isrc = data.isrc?.trim() || null
  if (data.transferFromOtherDistributor !== undefined) {
    updatePayload.transferFromOtherDistributor = data.transferFromOtherDistributor
  }
  if (data.previousDistributor !== undefined) {
    updatePayload.previousDistributor = data.previousDistributor?.trim() || null
  }
  if (data.originalReleaseDate !== undefined) {
    const raw = data.originalReleaseDate
    updatePayload.originalReleaseDate =
      typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : null
  }
  if (data.streamingScope !== undefined) {
    updatePayload.streamingScope = data.streamingScope as Track["streamingScope"]
  }
  if (data.smartlinkSlug !== undefined) {
    const s = data.smartlinkSlug?.trim()
    updatePayload.smartlinkSlug = s && s.length > 0 ? s : undefined
  }
  if (data.albumId !== undefined) {
    updatePayload.albumId = data.albumId ?? undefined
  }
  if (data.platformLinks !== undefined) {
    const links = data.platformLinks
    const normalized: Partial<typeof links> = {}
    for (const key of Object.keys(links) as Array<keyof typeof links>) {
      if (!Object.prototype.hasOwnProperty.call(links, key)) continue
      const value = links[key]
      normalized[key] = value === "" || value == null ? undefined : value
    }
    updatePayload.platformLinks = mergePartialPlatformLinks(current.platformLinks, normalized)
  }

  if (data.userId !== undefined) {
    updatePayload.userId = effectiveUserId
  }

  let updated = current
  let savedModeration: Awaited<ReturnType<typeof applyReleaseModerationStatus>> | undefined
  const hadMetaEdit = data.releaseDate !== undefined || Object.keys(updatePayload).length > 0
  if (data.releaseDate !== undefined) {
    const dateEdit = {
      track: current,
      patch: updatePayload,
      date: data.releaseDate || null,
      expectedDate: data.expectedReleaseDate,
    }
    try {
      if (releaseIdForModeration) {
        savedModeration = await applyReleaseModerationStatus({
          releaseId: releaseIdForModeration,
          status: data.status,
          moderationNote: data.moderationNote,
          actor: "admin",
          dateEdit,
        })
      }
      const next = savedModeration
        ? savedModeration.tracks.find(track => track.id === id)
        : await updateLegacyTrackDate(dateEdit)
      if (!next) throw new ReleaseDateConflict()
      updated = next
    } catch (error) {
      if (error instanceof ReleaseDateConflict) {
        return NextResponse.json({ error: error.message }, { status: 409 })
      }
      console.error("[admin/tracks] release date", error)
      return NextResponse.json({ error: "Не удалось обновить дату релиза" }, { status: 500 })
    }
  } else if (hadMetaEdit) {
    const next = await updateTrack(id, updatePayload)
    if (!next) {
      return NextResponse.json({ error: "Трек не найден" }, { status: 404 })
    }
    updated = next
  }

  let aiAnalysisText: string | null | undefined
  let releaseFromAi: Awaited<
    ReturnType<typeof import("@/lib/release-ai-analysis").saveAiAnalysisForTrack>
  >["release"] = null
  if (data.aiAnalysisText !== undefined) {
    const { saveAiAnalysisForTrack } = await import("@/lib/release-ai-analysis")
    const saved = await saveAiAnalysisForTrack({
      track: updated,
      text: data.aiAnalysisText,
    })
    aiAnalysisText = saved.aiAnalysisText
    releaseFromAi = saved.release
    updated = { ...updated, aiAnalysisText: saved.aiAnalysisText }
  } else {
    const { resolveAiAnalysisTextForTrack } = await import("@/lib/release-ai-analysis")
    aiAnalysisText = await resolveAiAnalysisTextForTrack(updated)
    updated = { ...updated, aiAnalysisText }
  }

  if (syncReleaseModeration && releaseIdForModeration) {
    const prevStatus = current.status
    const prevNote = current.moderationNote?.trim() || null
    const nextNote =
      data.moderationNote === undefined
        ? undefined
        : data.moderationNote && data.moderationNote.trim().length > 0
          ? data.moderationNote.trim()
          : null
    const statusChanged = data.status !== undefined && data.status !== prevStatus
    const noteChanged = nextNote !== undefined && nextNote !== prevNote

    const synced = savedModeration ?? await applyReleaseModerationStatus({
      releaseId: releaseIdForModeration,
      status: data.status,
      moderationNote: data.moderationNote,
      actor: "admin",
    })
    const syncedTrack = synced.tracks.find((t) => t.id === id) ?? updated

    // Снимок статуса уже включает meta; отдельный admin_edit - только если
    // статус/комментарий не менялись, а метаданные трека правили.
    if (hadMetaEdit && !statusChanged && !noteChanged) {
      const { tryCreateReleaseEntityVersion } = await import("@/lib/release-entity-versions")
      await tryCreateReleaseEntityVersion({
        releaseId: releaseIdForModeration,
        reason: "admin_edit",
        actor: "admin",
        note: `track ${id}`,
      })
    }
    await prepareReleasedSmartlinkPreviews(synced.tracks)
    return NextResponse.json({
      track: { ...syncedTrack, aiAnalysisText },
      release: releaseFromAi ?? synced.release,
    })
  }

  if ((hadMetaEdit || data.aiAnalysisText !== undefined) && releaseIdForModeration) {
    const { tryCreateReleaseEntityVersion } = await import("@/lib/release-entity-versions")
    await tryCreateReleaseEntityVersion({
      releaseId: releaseIdForModeration,
      reason: "admin_edit",
      actor: "admin",
      note:
        data.aiAnalysisText !== undefined
          ? `track ${id}; ai_analysis`
          : `track ${id}`,
    })
  }

  if (hadMetaEdit) await prepareReleasedSmartlinkPreviews(savedModeration?.tracks ?? [updated])
  return NextResponse.json({
    track: updated,
    ...(releaseFromAi || savedModeration ? { release: releaseFromAi ?? savedModeration?.release } : {}),
  })
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params

  const deleted = await deleteTrack(id)
  if (!deleted) {
    return NextResponse.json({ error: "Трек не найден" }, { status: 404 })
  }

  return NextResponse.json({ success: true })
}
