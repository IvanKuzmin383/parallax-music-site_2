import path from "node:path"
import { NextResponse, type NextRequest } from "next/server"
import sharp from "sharp"
import { parseMultipartRequestStream, readFilePrefix, type ParsedMultipartFile } from "../../../../lib/node-streaming-multipart"
import { parseRenderSettings } from "../../../../lib/public-tools/studio/settings"
import { JobError, getJob, publishInput, submitJob, visualizerUploadLimit } from "../../../../lib/visualizer-jobs"
import { jobResponse } from "./response"

export const runtime = "nodejs"
const MB = 1024 ** 2

export function GET(request: NextRequest) {
  return jobResponse(request, async owner => NextResponse.json(await getJob(owner)))
}

function audioMatches(ext: string, header: Buffer) {
  const magic = header.toString("latin1", 0, 4)
  switch (ext) {
    case ".wav": return ["RIFF", "RF64"].includes(magic) && header.toString("ascii", 8, 12) === "WAVE"
    case ".mp3": return magic.startsWith("ID3") || (header[0] === 255 && (header[1] & 0xe0) === 0xe0)
    case ".flac": return magic === "fLaC"
    case ".m4a": return header.toString("ascii", 4, 8) === "ftyp"
    case ".ogg": return magic === "OggS"
    default: return false
  }
}

async function storeInput(dir: string, file: ParsedMultipartFile) {
  const ext = path.extname(file.originalFilename).toLowerCase()
  if (!file.size) throw new JobError(400, "Загружен пустой файл.")
  if (file.fieldName === "audio") {
    // Полный разбор потоков, кодека и длительности выполняет FFprobe в воркере.
    if (!audioMatches(ext, await readFilePrefix(file.tempFilePath, 16))) {
      throw new JobError(400, "Проверьте содержимое аудио. Поддерживаются MP3, WAV, FLAC, M4A и Ogg.")
    }
  } else {
    if (file.size > 20 * MB) throw new JobError(413, "Изображение должно быть не больше 20 МБ.")
    const image = await sharp(file.tempFilePath, { limitInputPixels: 50_000_000 }).metadata().catch(() => null)
    const format = ext === ".jpg" ? "jpeg" : ext.slice(1)
    if (!image?.width || !image.height || !["jpeg", "png", "webp"].includes(format) || image.format !== format) {
      throw new JobError(400, "Выберите изображение JPG, PNG или WebP до 50 мегапикселей.")
    }
  }
  const name = file.fieldName + ext
  await publishInput(file.tempFilePath, path.join(dir, name))
  return name
}

async function receive(request: NextRequest, dir: string) {
  const body = await parseMultipartRequestStream(request, {
    strictFileWrites: true, uploadDir: dir, maxFiles: 3, maxFields: 2,
    maxBodySizeBytes: visualizerUploadLimit,
    maxFileSizeBytes: 80 * MB + 1, maxFieldSizeBytes: 16 * 1024,
  })
  try {
    const { files, getField, getFile } = body
    const requestId = getField("requestId")
    const audio = getFile("audio"), cover = getFile("cover"), logo = getFile("logo")
    if (!requestId || !audio || files.length !== [audio, cover, logo].filter(Boolean).length) {
      throw new JobError(400, "Проверьте аудио, обложку и логотип. Для каждого поля нужен один файл.")
    }
    let settings
    try {
      settings = parseRenderSettings(JSON.parse(getField("settings") ?? ""))
    } catch {
      throw new JobError(400, "Проверьте настройки видео и границы фрагмента.")
    }
    return {
      requestId: requestId.toLowerCase(), settings,
      audio: await storeInput(dir, audio),
      cover: cover ? await storeInput(dir, cover) : undefined,
      logo: logo ? await storeInput(dir, logo) : undefined,
    }
  } finally {
    await body.cleanup()
  }
}

export function POST(request: NextRequest) {
  return jobResponse(request, async owner => {
    if (Number(request.headers.get("content-length")) > visualizerUploadLimit) {
      throw new JobError(413, "Максимальный размер аудио 80 МБ, каждого изображения 20 МБ.")
    }
    return NextResponse.json(await submitJob(owner, dir => receive(request, dir)), { status: 202 })
  })
}
