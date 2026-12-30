import path from "path"
import crypto from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { createTrackWithWav } from "@/lib/new-track-files"
import {
  MultipartRequestError,
  parseMultipartRequestStream,
} from "@/lib/node-streaming-multipart"
import { validateWavFormatFromFilePath } from "@/lib/node-wav-validation"
import { getAudioDir, getTracksByReleaseId } from "@/lib/tracks"
import { GENRES } from "@/lib/track-constants"
import { getReleaseById, isReleaseEditableStatus } from "@/lib/releases"
import { MAX_RELEASE_WAV_MIB, RELEASE_WAV_LIMIT_BYTES } from "@/lib/cabinet-wav-upload-limits"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const { id: releaseId } = await params
  const release = await getReleaseById(releaseId)
  if (!release || release.userId.toLowerCase() !== session.email.toLowerCase()) {
    return NextResponse.json({ error: "Релиз не найден" }, { status: 404 })
  }

  if (!isReleaseEditableStatus(release.status)) {
    return NextResponse.json({ error: "Релиз нельзя редактировать" }, { status: 400 })
  }

  if (release.kind === "single" && (await getTracksByReleaseId(releaseId)).length > 0) {
    return NextResponse.json({ error: "Сингл может содержать только один трек" }, { status: 400 })
  }

  try {
    const multipart = await parseMultipartRequestStream(request, {
      maxFiles: 1,
      maxFields: 5,
      maxFileSizeBytes: RELEASE_WAV_LIMIT_BYTES,
      maxFieldSizeBytes: 16 * 1024,
    })

    try {
      const audio = multipart.getFile("audio")
      if (!audio || audio.size === 0) {
        return NextResponse.json({ error: "Аудиофайл обязателен" }, { status: 400 })
      }
      if (audio.size >= RELEASE_WAV_LIMIT_BYTES) {
        return NextResponse.json({ error: `Размер файла должен быть меньше ${MAX_RELEASE_WAV_MIB} МиБ` }, { status: 400 })
      }

      const wavError = await validateWavFormatFromFilePath(audio.tempFilePath)
      if (wavError) return NextResponse.json({ error: wavError }, { status: 400 })

      const trackId = crypto.randomUUID()
      const audioDir = await getAudioDir()
      const audioPath = path.join(audioDir, `${trackId}.wav`)

      const result = await createTrackWithWav(audio.tempFilePath, release.kind, {
        userId: session.email,
        releaseId,
        trackName: multipart.getField("trackName")?.trim() || "",
        genre: GENRES[0],
        mood: "",
        shortDescription: "",
        lyricsText: "",
        musicAuthor: "",
        lyricsAuthor: "",
        musicRights: "",
        musicAiService: "",
        lyricsRights: "",
        performanceRights: "",
        isInstrumental: false,
        backingAuthor: "",
        audioPath,
      })

      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
      return NextResponse.json({ track: result.track, tracks: result.tracks }, { status: 201 })
    } finally {
      await multipart.cleanup()
    }
  } catch (error) {
    if (error instanceof MultipartRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error("[releases/tracks POST]", { releaseId, code: (error as NodeJS.ErrnoException)?.code })
    return NextResponse.json({ error: "Не удалось загрузить аудио" }, { status: 500 })
  }
}
