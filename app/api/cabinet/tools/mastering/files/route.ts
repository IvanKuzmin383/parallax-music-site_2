import { NextRequest, NextResponse } from "next/server"
import { getCabinetSession, getCabinetToken } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { MAX_CABINET_WAV_BYTES, cabinetWavMaxSizeError } from "@/lib/cabinet-wav-upload-limits"
import { MultipartRequestError, parseMultipartRequestStream } from "@/lib/node-streaming-multipart"
import { validateWavFormatFromFilePath } from "@/lib/node-wav-validation"
import {
  TOOLS_MASTERING_FILE_TTL_DAYS,
  listToolsMasteringFilesForUser,
  sanitizeMasteringDownloadName,
  saveToolsMasteringFile,
} from "@/lib/tools-mastering-files"

export const runtime = "nodejs"

function toClientItem(file: Awaited<ReturnType<typeof listToolsMasteringFilesForUser>>[number]) {
  return {
    id: file.id,
    fileName: file.fileName,
    sizeBytes: file.sizeBytes,
    used: file.used,
    createdAt: file.createdAt,
    expiresAt: file.expiresAt,
    downloadPath: `/api/cabinet/tools/mastering/files/${encodeURIComponent(file.id)}/download`,
    ttlDays: TOOLS_MASTERING_FILE_TTL_DAYS,
  }
}

export async function GET(request: NextRequest) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const user = await getCabinetUserByEmail(session.email)
  if (!user) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })

  const items = await listToolsMasteringFilesForUser(user.id)
  return NextResponse.json({
    ttlDays: TOOLS_MASTERING_FILE_TTL_DAYS,
    items: items.map(toClientItem),
  })
}

/** Выдаём только сохранённый результат. Повтор того же WAV не требует второго кредита. */
export async function POST(request: NextRequest) {
  const session = getCabinetSession(getCabinetToken(request))
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const user = await getCabinetUserByEmail(session.email)
  if (!user) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })

  try {
    const form = await parseMultipartRequestStream(request, {
      maxFiles: 1, maxFields: 3, maxFileSizeBytes: MAX_CABINET_WAV_BYTES + 1,
      maxFieldSizeBytes: 1024, strictFileWrites: true,
    })
    try {
      const file = form.getFile("file")
      if (!file?.size) return NextResponse.json({ error: "Нужен непустой файл WAV" }, { status: 400 })
      if (file.size > MAX_CABINET_WAV_BYTES) {
        return NextResponse.json({ error: cabinetWavMaxSizeError() }, { status: 400 })
      }
      if (await validateWavFormatFromFilePath(file.tempFilePath, undefined, "online-mastering")) {
        return NextResponse.json({ error: "Не удалось прочитать WAV. Заново создайте мастер." }, { status: 400 })
      }
      const result = await saveToolsMasteringFile({
        userId: user.id,
        fileName: sanitizeMasteringDownloadName(form.getField("fileName") || file.originalFilename || "master.wav"),
        tempFilePath: file.tempFilePath,
        sizeBytes: file.size,
      })
      if (!result.ok) {
        if (result.error === "user_not_found") {
          return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })
        }
        return NextResponse.json({
          error: "Нужна оплата скачивания", code: result.error, entitlement: result.entitlement,
        }, { status: 402 })
      }
      return NextResponse.json({
        ok: true, used: result.file.used, entitlement: result.entitlement, reused: result.reused,
        ttlDays: TOOLS_MASTERING_FILE_TTL_DAYS, file: toClientItem(result.file),
      }, { status: result.reused ? 200 : 201 })
    } finally {
      await form.cleanup()
    }
  } catch (error) {
    if (error instanceof MultipartRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error("[tools-mastering-files] save failed", { code: (error as NodeJS.ErrnoException)?.code })
    return NextResponse.json({
      error: "Не удалось подтвердить сохранение. Проверьте раздел «Заказы» или повторите сохранение WAV.",
    }, { status: 500 })
  }
}
