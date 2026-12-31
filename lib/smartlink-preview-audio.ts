import { execFile } from "node:child_process"
import { createReadStream, createWriteStream } from "node:fs"
import { access, appendFile, mkdir, open, rename, stat, unlink } from "node:fs/promises"
import path from "node:path"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { getUploadsBasePath } from "@/lib/tracks"
import { hasWholePcmFrames, isReleaseWavDepth, parseWavFmtBody, type ParsedWavFmt } from "@/lib/wav-parse-stereo"
import {
  SMARTLINK_PREVIEW_AUDIO_DURATION_SEC,
  SMARTLINK_PREVIEW_AUDIO_START_MAX,
} from "@/lib/smartlink-theme"

const execFileAsync = promisify(execFile)

/** Параллельная генерация одного и того же файла - одна промиса. */
const inflight = new Map<string, Promise<SmartlinkPreviewFile>>()

export const SMARTLINK_PREVIEW_AUDIO_CACHE_CONTROL =
  "public, max-age=86400, stale-while-revalidate=604800"

export type SmartlinkPreviewFile = {
  path: string
  contentType: "audio/mpeg" | "audio/wav"
}

function clampStart(sec: number): number {
  if (!Number.isFinite(sec)) return 0
  return Math.min(SMARTLINK_PREVIEW_AUDIO_START_MAX, Math.max(0, Math.trunc(sec)))
}

async function getPreviewDir(): Promise<string> {
  const base = await getUploadsBasePath()
  const dir = path.join(base, "smartlink-previews")
  await mkdir(dir, { recursive: true })
  return dir
}

function cacheBase(trackId: string, startSec: number): string {
  return `${trackId}-s${clampStart(startSec)}-d${SMARTLINK_PREVIEW_AUDIO_DURATION_SEC}`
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

/** Нарезка PCM WAV без ffmpeg - надёжный fallback. */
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

async function tryFfmpegMp3(params: {
  sourcePath: string
  destPath: string
  startSec?: number
  durationSec?: number
}): Promise<void> {
  const tmpPath = `${params.destPath}.${process.pid}.${Date.now()}.tmp.mp3`
  const args = ["-y"]
  if (params.startSec != null && params.startSec > 0) {
    args.push("-ss", String(params.startSec))
  }
  if (params.durationSec != null && params.durationSec > 0) {
    args.push("-t", String(params.durationSec))
  }
  args.push(
    "-i",
    params.sourcePath,
    "-vn",
    "-acodec",
    "libmp3lame",
    "-b:a",
    "128k",
    "-ac",
    "2",
    "-ar",
    "44100",
    tmpPath,
  )
  try {
    await execFileAsync("ffmpeg", args, {
      timeout: 180_000,
      maxBuffer: 2 * 1024 * 1024,
    })
    const info = await stat(tmpPath)
    if (info.size < 1024) throw new Error("preview mp3 too small")
    await rename(tmpPath, params.destPath)
  } catch (err) {
    await unlink(tmpPath).catch(() => undefined)
    throw err
  }
}

/**
 * Перекодирует загруженный preview (wav/mp3) в единый preview.mp3 128k.
 * Полный файл без нарезки - старт хука берётся из theme на публичной отдаче.
 */
export async function transcodeSmartlinkUploadToMp3(params: {
  sourcePath: string
  destPath: string
}): Promise<void> {
  await tryFfmpegMp3({
    sourcePath: params.sourcePath,
    destPath: params.destPath,
  })
}

/**
 * Готовит короткий хук (mp3 через ffmpeg, иначе WAV-срез) и возвращает путь + content-type.
 */
export async function ensureSmartlinkPreviewAudio(params: {
  trackId: string
  sourceWavPath: string
  startSec: number
}): Promise<SmartlinkPreviewFile> {
  const startSec = clampStart(params.startSec)
  const base = cacheBase(params.trackId, startSec)
  const dir = await getPreviewDir()
  const mp3Path = path.join(dir, `${base}.mp3`)
  const wavPath = path.join(dir, `${base}.wav`)
  const lockKey = path.join(dir, base)

  try {
    const info = await stat(mp3Path)
    if (info.size > 1024) return { path: mp3Path, contentType: "audio/mpeg" }
  } catch {
    // continue
  }
  try {
    const info = await stat(wavPath)
    if (info.size > 1024) return { path: wavPath, contentType: "audio/wav" }
  } catch {
    // continue
  }

  const existing = inflight.get(lockKey)
  if (existing) return existing

  const job = (async (): Promise<SmartlinkPreviewFile> => {
    await access(params.sourceWavPath)
    try {
      await tryFfmpegMp3({
        sourcePath: params.sourceWavPath,
        destPath: mp3Path,
        startSec,
        durationSec: SMARTLINK_PREVIEW_AUDIO_DURATION_SEC,
      })
      return { path: mp3Path, contentType: "audio/mpeg" }
    } catch (ffmpegErr) {
      console.warn("[smartlink-preview] ffmpeg mp3 failed, falling back to wav slice", ffmpegErr)
      await sliceWavPreview({
        sourceWavPath: params.sourceWavPath,
        destPath: wavPath,
        startSec,
      })
      return { path: wavPath, contentType: "audio/wav" }
    } finally {
      inflight.delete(lockKey)
    }
  })()

  inflight.set(lockKey, job)
  return job
}
