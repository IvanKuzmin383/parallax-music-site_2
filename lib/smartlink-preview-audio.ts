import { execFile } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { createReadStream, createWriteStream } from "node:fs"
import { lstat, appendFile, mkdir, open, rename, stat, unlink } from "node:fs/promises"
import path from "node:path"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { queryOne } from "@/lib/database"
import { createFileRangeResponse } from "@/lib/node-file-range-response"
import { getUploadsBasePath, type Track } from "@/lib/tracks"
import type { CabinetSmartlink } from "@/lib/cabinet-smartlinks"
import { hasWholePcmFrames, isReleaseWavDepth, parseWavFmtBody, type ParsedWavFmt } from "@/lib/wav-parse-stereo"
import {
  SMARTLINK_PREVIEW_AUDIO_DURATION_SEC,
  SMARTLINK_PREVIEW_AUDIO_START_MAX,
} from "@/lib/smartlink-theme"

const execFileAsync = promisify(execFile)

const inflight = new Map<string, Promise<string>>()
const seconds = SMARTLINK_PREVIEW_AUDIO_DURATION_SEC
const pcmBytesPerSecond = 44100 * 2 * 2

export type PreviewInput = {
  /** Ключ трека tr-... или самостоятельного смартлинка sl-..., никогда не slug. */
  trackId: string
  sourceWavPath?: string | null
  startSec: number
}

export class PreviewError extends Error {}

export function previewErrorMessage(error: unknown) {
  return error instanceof PreviewError ? error.message : "Не удалось создать MP3. Попробуйте позже или обратитесь в поддержку."
}

function validKey(key: string) {
  if (!/^(tr|sl)-[a-zA-Z0-9_-]+$/.test(key)) throw new Error("Invalid preview key")
}

function validateStart(start: number) {
  if (!Number.isInteger(start) || start < 0 || start > SMARTLINK_PREVIEW_AUDIO_START_MAX) {
    throw new PreviewError("Укажите начало отрывка в секундах от 0 до " + SMARTLINK_PREVIEW_AUDIO_START_MAX)
  }
}

type WavLayout = ParsedWavFmt & {
  fmtBody: Buffer
  dataOffset: number
  dataSize: number
}

async function readWavLayout(filePath: string): Promise<WavLayout | null> {
  const fh = await open(filePath, "r")
  try {
    const header = Buffer.alloc(12)
    await fh.read(header, 0, 12, 0)
    if (header.toString("latin1", 0, 4) !== "RIFF" || header.toString("latin1", 8, 12) !== "WAVE") {
      return null
    }

    const end = header.readUInt32LE(4) + 8
    if (end > (await fh.stat()).size) return null
    let offset = 12
    let fmt: ParsedWavFmt | null = null
    let fmtBody: Buffer | undefined
    const chunkHead = Buffer.alloc(8)

    // Читаем чанки пока не найдём data (лимит - первые 8MB метаданных)
    while (offset < 8 * 1024 * 1024 && offset + 8 <= end) {
      const { bytesRead } = await fh.read(chunkHead, 0, 8, offset)
      if (bytesRead < 8) break
      const id = chunkHead.toString("latin1", 0, 4)
      const size = chunkHead.readUInt32LE(4)
      const bodyStart = offset + 8

      if (bodyStart + size + (size & 1) > end) return null
      if (id === "fmt ") {
        if (fmt) return null
        const buf = Buffer.alloc(Math.min(size, 40))
        if ((await fh.read(buf, 0, buf.length, bodyStart)).bytesRead !== buf.length) return null
        fmt = parseWavFmtBody(buf, size)
        if (!fmt || fmt.audioFormat !== 1 || !fmt.sampleRate || !isReleaseWavDepth(fmt)) return null
        // Сохраняем маску каналов и значащие биты PCM, но не посторонние метаданные.
        fmtBody = buf.subarray(0, fmt.validBitsPerSample === undefined ? 16 : 40)
        if (fmtBody.length === 40) fmtBody.writeUInt16LE(22, 16)
      } else if (id === "data") {
        if (!fmt || !fmtBody || !hasWholePcmFrames(fmt, size)) return null
        return { ...fmt, fmtBody, dataOffset: bodyStart, dataSize: size }
      }

      offset = bodyStart + size + (size % 2)
    }

    return null
  } finally {
    await fh.close()
  }
}

function buildWavHeader({ fmtBody, sampleRate, blockAlign }: WavLayout, dataSize: number): Buffer {
  const buf = Buffer.alloc(28 + fmtBody.length)
  buf.write("RIFF", 0)
  buf.writeUInt32LE(buf.length - 8 + dataSize + (dataSize & 1), 4)
  buf.write("WAVEfmt ", 8)
  buf.writeUInt32LE(fmtBody.length, 16)
  fmtBody.copy(buf, 20)
  buf.writeUInt32LE(sampleRate * blockAlign, 28)
  buf.write("data", buf.length - 8)
  buf.writeUInt32LE(dataSize, buf.length - 4)
  return buf
}

/** Нарезка PCM WAV для внутренних задач. Публично WAV не отдаём. */
export async function sliceWavPreview(params: {
  sourceWavPath: string
  destPath: string
  startSec: number
}): Promise<void> {
  const layout = await readWavLayout(params.sourceWavPath)
  if (!layout) throw new Error("unsupported wav for preview slice")

  const bytesPerSec = layout.sampleRate * layout.blockAlign
  const startByte =
    Math.floor((params.startSec * bytesPerSec) / layout.blockAlign) * layout.blockAlign
  const wantBytes =
    Math.floor((SMARTLINK_PREVIEW_AUDIO_DURATION_SEC * bytesPerSec) / layout.blockAlign) *
    layout.blockAlign
  const available = Math.max(0, layout.dataSize - startByte)
  const dataSize = Math.min(wantBytes, available)
  if (dataSize < layout.blockAlign * layout.sampleRate) {
    // меньше ~1 сек - слишком мало
    throw new Error("preview slice too short")
  }

  const absStart = layout.dataOffset + startByte
  const tmpPath = `${params.destPath}.${process.pid}.${Date.now()}.tmp.wav`
  const header = buildWavHeader(layout, dataSize)
  const out = createWriteStream(tmpPath)
  const rs = createReadStream(params.sourceWavPath, {
    start: absStart,
    end: absStart + dataSize - 1,
  })
  try {
    await new Promise<void>((resolve, reject) => {
      out.write(header, (err) => (err ? reject(err) : resolve()))
    })
    await pipeline(rs, out)
    if (dataSize & 1) await appendFile(tmpPath, Buffer.alloc(1))
    const info = await stat(tmpPath)
    if (info.size < 1024 || info.size !== header.length + dataSize + (dataSize & 1)) {
      throw new Error("incomplete preview wav")
    }
    await rename(tmpPath, params.destPath)
  } catch (err) {
    await unlink(tmpPath).catch(() => undefined)
    throw err
  }
}

// Отпечаток версии, без исходного пути и пользовательских тегов.
// Храним его внутри MP3, чтобы замена файла и отметки была атомарной.
async function sourceVersion(file: string) {
  const info = await lstat(file, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null
    throw error
  })
  if (!info?.isFile()) return null
  const key = [path.basename(file), info.size, info.ino, info.mtimeNs, info.ctimeNs].join(":")
  return "pm-v1-" + createHash("sha256").update(key).digest("hex")
}

async function hasVersion(file: string, version: string) {
  // Наш кодировщик пишет единственный ASCII-комментарий в начале ID3v2.
  const handle = await open(file, "r")
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(512), 0, 512, 0)
    return buffer.subarray(0, bytesRead).includes(version)
  } finally {
    await handle.close()
  }
}

/** Декодируем только запрошенное окно с небольшим запасом. Не доверяем заголовку загрузки.
 * На коротком треке от нулевой секунды оставляем за пределами отрывка последнюю пятую часть. */
export async function transcodeSmartlinkUploadToMp3(params: {
  sourcePath: string
  destPath: string
  startSec: number
  legacyStartSec?: number
  version?: string
}): Promise<void> {
  const { sourcePath, destPath, startSec } = params
  validateStart(startSec)
  const format = path.extname(sourcePath).toLowerCase().slice(1)
  if (format !== "wav" && format !== "mp3") throw new PreviewError("Нужен WAV или MP3")
  const common = ["-nostdin", "-v", "error", "-xerror", "-threads", "1"]
  const options = { timeout: 60_000, windowsHide: true, maxBuffer: pcmBytesPerSecond * (seconds + 1) }
  const { stdout } = await execFileAsync("ffmpeg", [
    ...common, "-protocol_whitelist", "file,pipe", "-f", format, "-ss", String(startSec),
    "-i", sourcePath, "-map", "0:a:0", "-vn", "-t", String(seconds + 0.25),
    "-ac", "2", "-ar", "44100", "-f", "s16le", "pipe:1",
  ], { ...options, encoding: "buffer" })
  const duration = stdout.byteLength / pcmBytesPerSecond
  if (duration < 1) throw new PreviewError("От выбранной секунды осталось меньше секунды звука. Выберите начало раньше.")
  // Запас на задержку кодека и служебный кадр, чтобы даже контейнер укладывался в лимит.
  const limit = params.legacyStartSec == null ? seconds : 25
  const fromBeginning = (params.legacyStartSec ?? startSec) === 0
  const length = Math.min(limit - 0.12, fromBeginning && duration < limit ? duration * 0.8 : duration)
  const samples = stdout.subarray(0, Math.floor(length * 44100) * 4)
  const tmp = destPath + "." + randomUUID() + ".tmp.mp3"
  try {
    const job = execFileAsync("ffmpeg", [
      ...common, "-f", "s16le", "-ac", "2", "-ar", "44100", "-i", "pipe:0",
      "-map_metadata", "-1", ...(params.version ? ["-metadata", "comment=" + params.version] : []),
      "-c:a", "libmp3lame", "-b:a", "128k", "-n", tmp,
    ], options)
    // При раннем завершении кодека ошибку возвращает сам execFile.
    job.child.stdin?.on("error", () => {}).end(samples)
    await job
    if (!(await isClip(tmp))) throw new Error("Invalid encoded preview")
    if (params.version && (!await hasVersion(tmp, params.version) || await sourceVersion(sourcePath) !== params.version)) {
      throw new PreviewError("Файл трека изменился. Подготовьте отрывок ещё раз.")
    }
    await rename(tmp, destPath)
  } finally {
    await unlink(tmp).catch(() => undefined)
  }
}

async function isClip(file: string) {
  const info = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null
    throw error
  })
  return Boolean(info?.isFile() && info.size > 1024 && info.size <= 16_000 * seconds)
}

function locations(root: string, input: PreviewInput) {
  validKey(input.trackId)
  validateStart(input.startSec)
  const dir = path.join(root, "smartlink-previews")
  const base = path.join(dir, input.trackId + "-s" + input.startSec + "-d" + seconds)
  return { dir, base, file: base + "-v2.mp3" }
}

export function isUploadedClip(file: string | null | undefined) {
  return Boolean(file && /^clip-s\d+-[a-f0-9-]{36}\.mp3$/.test(path.basename(file)))
}

export async function standalonePreviewInput(link: CabinetSmartlink): Promise<PreviewInput> {
  // Импорт из релиза использует уже готовый отрывок трека. У прежних ссылок
  // с путём к WAV ключ sl- сохраняем, чтобы найти их собственный старый кэш.
  const file = link.previewAudioPath
  const shared = link.trackId && (!file || path.basename(file).startsWith("tr-" + link.trackId + "-s"))
  const track = shared ? await queryOne<{ audio_path: string }>(
    `SELECT t.audio_path FROM tracks t JOIN cabinet_users u ON LOWER(t.user_id) = LOWER(u.email)
      WHERE t.id = ? AND u.id = ?`, [link.trackId, link.userId],
  ) : undefined
  return {
    trackId: shared ? "tr-" + link.trackId : "sl-" + link.id,
    sourceWavPath: track?.audio_path || file,
    startSec: link.theme.previewAudioStartSec,
  }
}

async function currentVersion(root: string, input: PreviewInput) {
  const source = input.sourceWavPath
  if (!source) return null
  const dir = path.dirname(source)
  if (dir !== path.join(root, "audio") &&
      !(input.trackId.startsWith("sl-") && dir === path.join(root, "smartlinks", input.trackId.slice(3)))) return null
  return sourceVersion(source)
}

/** Загруженный вручную MP3 уже нарезан. Повторно смещать начало нельзя. */
export async function findSmartlinkPreview(input: PreviewInput): Promise<string | null> {
  const root = await getUploadsBasePath(true)
  const { file } = locations(root, input)
  const src = input.sourceWavPath
  if (src && isUploadedClip(src)) {
    if (!input.trackId.startsWith("sl-") ||
      path.dirname(src) !== path.join(root, "smartlinks", input.trackId.slice(3)) ||
      !path.basename(src).startsWith("clip-s" + input.startSec + "-")) return null
    return await isClip(src) ? src : null
  }
  if (!await isClip(file)) return null
  const version = await currentVersion(root, input)
  // После переноса оригинала сохраняем доступ и к старым MP3 без отметки.
  return !version || await hasVersion(file, version) ? file : null
}

async function makeClip(input: PreviewInput) {
  const root = await getUploadsBasePath(true)
  const { dir, file } = locations(root, input)
  const missing = new PreviewError("Исходный файл недоступен. Для нового отрывка обратитесь в поддержку.")
  if (isUploadedClip(input.sourceWavPath)) throw new PreviewError("Для другого начала выберите и загрузите файл заново.")
  let source = input.sourceWavPath
  let startSec = input.startSec
  let legacyStartSec: number | undefined
  // Не отдаём ранее загруженный полный MP3 и не режем уже подготовленный MP3 второй раз.
  const version = await currentVersion(root, input)
  if (!source || !version) {
    // Старый кэш мог пережить оригинал. Он уже начинается с выбранной секунды.
    const old = path.join(dir, input.trackId + "-s" + input.startSec + "-d25")
    const mp3 = old + ".mp3"
    const wav = old + ".wav"
    source = (await lstat(mp3).catch(() => null))?.isFile() ? mp3 : wav
    if (!(await lstat(source).catch(() => null))?.isFile()) throw missing
    startSec = 0
    legacyStartSec = input.startSec
  }
  await mkdir(dir, { recursive: true })
  await transcodeSmartlinkUploadToMp3({ sourcePath: source, destPath: file, startSec, legacyStartSec, version: version ?? undefined })
  return file
}

export async function ensureSmartlinkPreviewAudio(input: PreviewInput): Promise<string> {
  const ready = await findSmartlinkPreview(input)
  if (ready) return ready
  const key = input.trackId + ":" + input.startSec
  const pending = inflight.get(key)
  if (pending) {
    // Параллельный запрос мог прийти уже с другим оригиналом.
    await pending
    return ensureSmartlinkPreviewAudio(input)
  }
  const job = makeClip(input).finally(() => inflight.delete(key))
  inflight.set(key, job)
  return job
}

/** До пакетной подготовки старые ссылки продолжают работать при первом обращении. */
export async function publishedPreview(input: PreviewInput | null) {
  if (!input) return null
  try {
    return await ensureSmartlinkPreviewAudio(input)
  } catch (error) {
    if (!(error instanceof PreviewError)) console.error("[smartlink] MP3 unavailable", input.trackId)
    return null
  }
}

/** Ссылки площадок могут создать адрес автоматически, в обход редактора
 * смартлинка. Готовим запасной MP3 после транзакции, не включая звук.
 * Сбой подготовки не отменяет публикацию, его покажет проверка готовности. */
export async function prepareReleasedSmartlinkPreviews(tracks: Track[]) {
  for (const track of tracks) {
    if (track.status !== "released" || !track.smartlinkSlug?.trim()) continue
    await publishedPreview({
      trackId: "tr-" + track.id,
      sourceWavPath: track.audioPath,
      startSec: track.smartlinkTheme?.previewAudioStartSec ?? 0,
    })
  }
}

export async function previewResponse(file: string, request: Request) {
  const result = createFileRangeResponse({
    contentType: "audio/mpeg", absPath: file, fileSize: (await stat(file)).size,
    rangeHeader: request.headers.get("range"),
    contentDisposition: 'inline; filename="preview.mp3"',
  })
  result.headers.set("X-Content-Type-Options", "nosniff")
  result.headers.set("Cache-Control", "private, no-store")
  return result
}
