import { createHash } from "node:crypto"
import { constants, promises as fs } from "node:fs"
import { NextRequest, NextResponse } from "next/server"
import { getCabinetSession, getCabinetToken } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import {
  getToolsMasteringFileForUser,
  sanitizeMasteringDownloadName,
  TOOLS_MASTERING_FILE_TTL_DAYS,
} from "@/lib/tools-mastering-files"
import { getMasteringStorageDir, masteringVolumeId, masteringWavPath } from "@/lib/tools-mastering-storage"

export const runtime = "nodejs"

type RouteCtx = { params: Promise<{ id: string }> }

function storageUnavailable(id: string, error: unknown) {
  const code = (error as NodeJS.ErrnoException)?.code ?? (error instanceof Error ? error.message : undefined)
  console.error("[tools-mastering-files] storage unavailable", { id, code })
  return NextResponse.json({ error: "Хранилище временно недоступно. Попробуйте позже." }, { status: 503 })
}

export async function GET(request: NextRequest, context: RouteCtx) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const user = await getCabinetUserByEmail(session.email)
  if (!user) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })

  const { id } = await context.params
  const file = await getToolsMasteringFileForUser(id, user.id)
  if (!file) {
    return NextResponse.json(
      { error: `Файл не найден или срок хранения истёк (${TOOLS_MASTERING_FILE_TTL_DAYS} дней)` },
      { status: 404 },
    )
  }

  let dir: string
  let volume: string
  let fullPath: string
  try {
    dir = await getMasteringStorageDir(user.id)
    volume = await masteringVolumeId(dir)
    if (file.volume != null && volume !== file.volume) throw new Error("MASTERING_VOLUME_CHANGED")
    fullPath = masteringWavPath(dir, file.storageName)
  } catch (error) {
    return storageUnavailable(id, error)
  }

  let data
  try {
    const entry = await fs.lstat(fullPath, { bigint: true })
    if (!entry.isFile() || entry.nlink !== BigInt(1) || entry.size !== BigInt(file.sizeBytes)) {
      return storageUnavailable(id, new Error("UNEXPECTED_MASTERING_FILE"))
    }
    // Проверяем и читаем через один дескриптор, в том числе на системах без O_NOFOLLOW.
    const handle = await fs.open(fullPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const opened = await handle.stat({ bigint: true })
      if (!opened.isFile() || opened.dev !== entry.dev || opened.ino !== entry.ino ||
          opened.nlink !== BigInt(1) || opened.size !== entry.size) {
        return storageUnavailable(id, new Error("MASTERING_FILE_CHANGED"))
      }
      data = await handle.readFile()
    } finally {
      await handle.close()
    }
    if (data.byteLength !== file.sizeBytes ||
        (file.contentSha256 && createHash("sha256").update(data).digest("hex") !== file.contentSha256)) {
      return storageUnavailable(id, new Error("MASTERING_FILE_DAMAGED"))
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === "ENOENT") {
      // Том мог отключиться между проверкой каталога и открытием WAV.
      if (await masteringVolumeId(dir).catch(() => null) !== volume) {
        return storageUnavailable(id, new Error("MASTERING_VOLUME_CHANGED"))
      }
      return NextResponse.json({ error: "Файл не найден на диске" }, { status: 404 })
    }
    console.error("[tools-mastering-files] read failed", { id, code })
    return NextResponse.json({ error: "Не удалось прочитать файл. Попробуйте позже." }, { status: 500 })
  }

  const name = sanitizeMasteringDownloadName(file.fileName)
  const fallback = /^[\w. -]+$/.test(name) ? name : "master.wav"
  return new NextResponse(data, {
    headers: {
      "Content-Type": "audio/wav",
      "Content-Length": String(data.byteLength),
      "Content-Disposition": `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  })
}
