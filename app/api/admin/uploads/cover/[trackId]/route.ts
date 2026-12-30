import { NextRequest, NextResponse } from "next/server"
import { getAdminToken, verifySession } from "@/lib/auth"
import { validateCabinetCoverImageFromFilePath } from "@/lib/cabinet-cover-validation"
import { getTrackById, getCoversDir } from "@/lib/tracks"
import { replaceAdminCover } from "@/lib/album-cover-sync"
import { createReadStream } from "node:fs"
import { stat } from "fs/promises"
import { Readable } from "node:stream"
import {
  MultipartRequestError,
  parseMultipartRequestStream,
} from "@/lib/node-streaming-multipart"
import path from "path"

const MAX_COVER_SIZE = 20 * 1024 * 1024 // 20 MB

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ trackId: string }> }
) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { trackId } = await params
  const track = await getTrackById(trackId)
  if (!track) {
    return NextResponse.json({ error: "Трек не найден" }, { status: 404 })
  }

  if (!track.coverPath.trim()) {
    return NextResponse.json({ error: "Обложка ещё не загружена" }, { status: 404 })
  }

  try {
    const info = await stat(track.coverPath)
    const stream = createReadStream(track.coverPath)
    const body = Readable.toWeb(stream) as ReadableStream
    const ext = path.extname(track.coverPath).toLowerCase()
    const contentType =
      ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/jpeg"

    return new NextResponse(body, {
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(info.size),
      },
    })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return NextResponse.json({ error: "Файл обложки не найден" }, { status: 404 })
    }
    console.error("Error serving admin cover:", error)
    return NextResponse.json(
      { error: "Не удалось загрузить обложку" },
      { status: 500 }
    )
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ trackId: string }> }
) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { trackId } = await params
  const track = await getTrackById(trackId)
  if (!track) {
    return NextResponse.json({ error: "Трек не найден" }, { status: 404 })
  }

  try {
    const multipart = await parseMultipartRequestStream(request, {
      maxFiles: 1,
      maxFields: 4,
      maxFileSizeBytes: MAX_COVER_SIZE,
      maxFieldSizeBytes: 8 * 1024,
    })
    try {
      const coverFile = multipart.getFile("cover")

      if (!coverFile) {
        return NextResponse.json(
          { error: "Файл обложки не предоставлен" },
          { status: 400 }
        )
      }

      const coverExt = coverFile.originalFilename.toLowerCase().split(".").pop()
      if (!["jpg", "jpeg", "png"].includes(coverExt ?? "")) {
        return NextResponse.json(
          { error: "Обложка должна быть в формате JPEG или PNG" },
          { status: 400 }
        )
      }

      if (coverFile.size > MAX_COVER_SIZE) {
        return NextResponse.json(
          { error: "Размер обложки не должен превышать 20 MB" },
          { status: 400 }
        )
      }

      const coversDir = await getCoversDir()
      const coverExtNormalized = coverExt === "png" ? "png" : "jpg"

      const coverValidationError = await validateCabinetCoverImageFromFilePath(
        coverFile.tempFilePath,
        coverExt,
        coverFile.size
      )
      if (coverValidationError) {
        return NextResponse.json({ error: coverValidationError }, { status: 400 })
      }

      const updated = await replaceAdminCover(track, coverFile.tempFilePath, coversDir, coverExtNormalized)
      if (!updated) {
        return NextResponse.json(
          { error: "Обложка или состав релиза изменились. Обновите карточку и проверьте данные." },
          { status: 409 }
        )
      }
      return NextResponse.json({
        track: updated, success: true, ...(track.albumId ? { albumCoverSynced: true } : {}),
      })
    } finally {
      await multipart.cleanup()
    }
  } catch (error) {
    if (error instanceof MultipartRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error("Error uploading cover:", error)
    return NextResponse.json(
      { error: "Не удалось загрузить обложку" },
      { status: 500 }
    )
  }
}
