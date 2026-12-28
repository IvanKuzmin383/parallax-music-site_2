import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import {
  getUploadDraftById,
  type UploadDraft,
} from "@/lib/upload-drafts"
import { DraftMediaConflict, UploadDraftMedia } from "@/lib/upload-draft-media"
import {
  MultipartRequestError,
  parseMultipartRequestStream,
} from "@/lib/node-streaming-multipart"
import { validateWavFormatFromFilePath } from "@/lib/node-wav-validation"
import { MAX_CABINET_WAV_BYTES, cabinetWavMaxSizeError } from "@/lib/cabinet-wav-upload-limits"

const MAX_AUDIO_SIZE = MAX_CABINET_WAV_BYTES

async function attachAlbumTrackAudio(params: {
  draft: UploadDraft
  media: UploadDraftMedia
  tempId: string
  newRelPath: string
}) {
  const { draft, media, tempId, newRelPath } = params
  if (!Array.isArray(draft.payload.albumTracks) ||
      !draft.payload.albumTracks.some(track => String(track?.tempId ?? "").trim() === tempId)) {
    return NextResponse.json({ error: "Трек черновика не найден" }, { status: 404 })
  }
  try {
    const updated = await media.updateAlbumAudio(draft, tempId, newRelPath)
    return NextResponse.json({ ok: true, draft: updated, tempId, audioRelPath: newRelPath })
  } catch (error) {
    if (error instanceof DraftMediaConflict) return NextResponse.json({ error: error.message }, { status: 409 })
    throw error
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const { id } = await params
  const draft = await getUploadDraftById(id)
  if (!draft || draft.userId.toLowerCase() !== session.email.toLowerCase()) {
    return NextResponse.json({ error: "Черновик не найден" }, { status: 404 })
  }
  if (draft.kind !== "album") {
    return NextResponse.json({ error: "Для сингла используйте обычную загрузку аудио черновика" }, { status: 400 })
  }
  if (!["collecting", "awaiting_payment", "paid"].includes(draft.status)) {
    return NextResponse.json({ error: "Этот черновик больше нельзя редактировать" }, { status: 400 })
  }

  const contentType = request.headers.get("content-type") ?? ""
  const media = new UploadDraftMedia()
  if (contentType.includes("application/json")) {
    let body: { tempId?: unknown; audioRelPath?: unknown }
    try {
      body = (await request.json()) as { tempId?: unknown; audioRelPath?: unknown }
    } catch {
      return NextResponse.json({ error: "Неверный JSON" }, { status: 400 })
    }
    const tempId = typeof body.tempId === "string" ? body.tempId.trim() : ""
    const audioRelPath = typeof body.audioRelPath === "string" ? body.audioRelPath.trim() : ""
    if (!tempId || !audioRelPath) {
      return NextResponse.json({ error: "Передайте tempId и audioRelPath" }, { status: 400 })
    }
    const claimed = await media.claimAudio(session.email, audioRelPath)
    if (!claimed.ok) {
      return NextResponse.json({ error: claimed.error }, { status: claimed.status })
    }
    return attachAlbumTrackAudio({ draft, media, tempId, newRelPath: claimed.relPath })
  }

  try {
    const multipart = await parseMultipartRequestStream(request, {
      maxFiles: 1,
      maxFields: 4,
      maxFileSizeBytes: MAX_AUDIO_SIZE,
      maxFieldSizeBytes: 8 * 1024,
    })
    try {
      const tempId = `${multipart.getField("tempId") ?? ""}`.trim()
      const claimedRaw = `${multipart.getField("audioRelPath") ?? ""}`.trim()
      const audio = multipart.getFile("audio")
      if (!tempId) {
        return NextResponse.json({ error: "Передайте tempId" }, { status: 400 })
      }

      if (claimedRaw) {
        const claimed = await media.claimAudio(session.email, claimedRaw)
        if (!claimed.ok) {
          return NextResponse.json({ error: claimed.error }, { status: claimed.status })
        }
        return await attachAlbumTrackAudio({ draft, media, tempId, newRelPath: claimed.relPath })
      }

      if (!audio) {
        return NextResponse.json({ error: "Передайте tempId и WAV-файл" }, { status: 400 })
      }
      const ext = audio.originalFilename.toLowerCase().split(".").pop()
      if (ext !== "wav") return NextResponse.json({ error: "Аудио должно быть в формате WAV" }, { status: 400 })
      if (audio.size > MAX_AUDIO_SIZE) {
        return NextResponse.json({ error: cabinetWavMaxSizeError() }, { status: 400 })
      }
      const wavError = await validateWavFormatFromFilePath(audio.tempFilePath)
      if (wavError) return NextResponse.json({ error: wavError }, { status: 400 })

      const newRelPath = media.add(audio.tempFilePath, "wav")
      return await attachAlbumTrackAudio({ draft, media, tempId, newRelPath })
    } finally {
      await multipart.cleanup()
    }
  } catch (error) {
    if (error instanceof MultipartRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error("Error uploading album draft audio:", error)
    return NextResponse.json({ error: "Не удалось загрузить аудио трека черновика" }, { status: 500 })
  }
}
