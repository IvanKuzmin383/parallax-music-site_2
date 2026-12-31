import { NextRequest, NextResponse } from "next/server"
import path from "node:path"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getTrackById } from "@/lib/tracks"
import { getReleaseById } from "@/lib/releases"
import type { UploadDraftPayload } from "@/lib/upload-drafts"
import { UploadDraftMedia } from "@/lib/upload-draft-media"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ trackId: string }> }
) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  }

  try {
    const { trackId } = await params
    const track = await getTrackById(trackId)
    if (!track || track.userId.toLowerCase() !== session.email.toLowerCase()) {
      return NextResponse.json({ error: "Трек не найден" }, { status: 404 })
    }
    if (track.status !== "upload_pending" && track.status !== "rejected") {
      return NextResponse.json(
        { error: "Редактирование доступно только для статуса 'Требуется доработка' или 'Отклонено'" },
        { status: 400 }
      )
    }

    if (track.releaseId) {
      const release = await getReleaseById(track.releaseId)
      if (!release || release.userId.toLowerCase() !== session.email.toLowerCase()) {
        return NextResponse.json({ error: "Релиз не найден" }, { status: 404 })
      }
      if (release.status !== "upload_pending" && release.status !== "rejected") {
        return NextResponse.json({ error: "Релиз уже изменился. Обновите страницу." }, { status: 409 })
      }
      return NextResponse.json({
        releaseId: release.id,
        continueHref: `/cabinet/upload/${encodeURIComponent(release.id)}?step=6`,
      })
    }

    const payload: UploadDraftPayload = {
      sourceTrackId: track.id,
      trackName: track.trackName,
      artistName: track.artistName,
      genre: track.genre,
      mood: track.mood,
      shortDescription: track.shortDescription,
      lyricsText: track.lyricsText,
      lyricsAuthor: track.lyricsAuthor,
      musicAuthor: track.musicAuthor,
      musicRights: track.musicRights,
      musicAiService: track.musicAiService,
      lyricsRights: track.lyricsRights,
      performanceRights: track.performanceRights,
      isInstrumental: track.isInstrumental,
      backingAuthor: track.backingAuthor,
      tiktokSoundStartSec: track.tiktokSoundStartSec ?? null,
      requestAiCover: Boolean(track.needsAiCover),
      streamingScope: track.streamingScope,
      releaseDate: track.releaseDate,
      addons: {},
    }

    const media = new UploadDraftMedia()
    const audioRelPath = media.add(track.audioPath, "wav")
    let coverRelPath: string | undefined
    if (!track.needsAiCover && track.coverPath?.trim()) {
      const ext = path.extname(track.coverPath).slice(1).toLowerCase() || "jpg"
      coverRelPath = media.add(track.coverPath, ext)
    }
    const draft = await media.create({
      userId: session.email,
      kind: "single",
      status: "collecting",
      payload,
      audioRelPath,
      coverRelPath,
    })

    return NextResponse.json({
      draft,
      continueHref: `/cabinet/upload?draftId=${encodeURIComponent(draft.id)}`,
    })
  } catch (error) {
    console.error("track edit draft error:", error)
    return NextResponse.json({ error: "Не удалось подготовить черновик для редактирования" }, { status: 500 })
  }
}
