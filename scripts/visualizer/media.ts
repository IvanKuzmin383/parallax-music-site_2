import { spawn } from "node:child_process"
import { link, lstat, mkdtemp, open, readFile, rm, unlink, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import sharp from "sharp"

type Sources = {
  audio: string
  cover?: string
  logo?: string
  settings: { start: number; length: number }
}
type Stream = {
  codec_type?: string
  codec_name?: string
  channels?: number
  sample_rate?: string
  disposition?: { attached_pic?: number }
}

const maxSeconds = 600
const rate = 44100
const unsupported = "Выберите аудио в формате MP3, WAV, FLAC, M4A или OGG."
const broken = "Не удалось прочитать аудиофайл. Проверьте файл и попробуйте ещё раз."
const tooLong = "Длительность трека превышает 10 минут."
const invalidRange = "Выбранный фрагмент выходит за границы трека."
const invalidImage = "Используйте изображение JPG, PNG или WebP до 20 МБ и 50 мегапикселей."

function localPath(input: string) {
  // Only local paths produced by the worker. Exclude network shares, URLs and NTFS streams.
  const path = process.platform === "win32" ? input.replace(/^[a-z]:(?=[\\/])/i, "") : input
  if (!path || /^[\\/]{2}/.test(path) || path.includes(":") || path.includes("\0")) {
    throw new Error("Для обработки нужен локальный файл.")
  }
  return resolve(input)
}

async function source(input: string, mb: number) {
  const path = localPath(input)
  const info = await lstat(path)
  if (!info.isFile() || !info.size || info.size > mb * 1024 ** 2) {
    throw new Error(mb === 80 ? "Выберите аудиофайл до 80 МБ." : invalidImage)
  }
  return path
}

async function audioInput(path: string) {
  const file = await open(path, "r")
  const data = Buffer.alloc(12)
  try {
    await file.read(data, 0, data.length, 0)
  } finally {
    await file.close()
  }
  const header = data.toString("latin1")
  // Pin the demuxer before probing. Never auto-detect playlists or accept external MOV references.
  if (/^(RIFF|RF64)/.test(header) && header.slice(8) === "WAVE") return "wav"
  if (header.startsWith("ID3") || (data[0] === 255 && (data[1] & 224) === 224)) return "mp3"
  if (header.startsWith("fLaC")) return "flac"
  if (header.startsWith("OggS")) return "ogg"
  if (header.slice(4, 8) === "ftyp") return "mov"
  throw new Error(unsupported)
}

async function run(
  program: string,
  args: string[],
  signal: AbortSignal,
  onData: (data: Buffer) => void,
) {
  signal.throwIfAborted()
  await new Promise<void>((success, reject) => {
    const child = spawn(program, args, { windowsHide: true, shell: false, stdio: ["ignore", "pipe", "ignore"] })
    let failure: unknown
    const stop = (error: unknown) => {
      failure ??= error
      child.kill("SIGKILL")
    }
    const cancel = () => stop(signal.reason)
    const timeout = setTimeout(() => stop(new Error("Обработка аудио заняла слишком много времени.")), 90_000)
    signal.addEventListener("abort", cancel, { once: true })
    child.once("error", () => { failure ??= new Error("Не удалось запустить обработку аудио.") })
    child.stdout.once("error", () => stop(new Error(broken)))
    child.stdout.on("data", (chunk: Buffer) => {
      if (failure) return
      try {
        onData(chunk)
      } catch (error) {
        stop(error)
      }
    })
    // Wait for the process to release its files before trying to remove them on Windows.
    child.once("close", code => {
      clearTimeout(timeout)
      signal.removeEventListener("abort", cancel)
      if (failure) reject(failure)
      else if (code !== 0) reject(new Error(broken))
      else success()
    })
  })
}

async function audio(job: Sources, target: string, signal: AbortSignal) {
  const path = await source(job.audio, 80)
  const format = await audioInput(path)
  const input = [
    "-v", "error", "-max_alloc", "67108864", "-threads", "1",
    "-protocol_whitelist", "file", "-f", format,
    ...(format === "mov" ? ["-enable_drefs", "0"] : []),
    "-i", path,
  ]
  let json = ""
  await run(process.env.VISUALIZER_FFPROBE || "ffprobe", [
    "-of", "json", "-show_entries",
    "stream=codec_type,codec_name,channels,sample_rate:stream_disposition=attached_pic", ...input,
  ], signal, chunk => {
    if (json.length + chunk.length > 65536) throw new Error(unsupported)
    json += chunk.toString("utf8")
  })
  const { streams = [] }: { streams?: Stream[] } = JSON.parse(json)
  const main = streams.filter(stream => !stream.disposition?.attached_pic)
  const { codec_name = "", codec_type, channels, sample_rate } = main[0] ?? {}
  const hz = Number(sample_rate)
  const accepted = {
    wav: /^pcm_/, mp3: /^mp3$/, flac: /^flac$/, mov: /^(aac|alac)$/, ogg: /^(vorbis|opus|flac)$/,
  }
  if (main.length !== 1 || codec_type !== "audio" || !accepted[format].test(codec_name)
    || !Number.isInteger(hz) || hz < 8000 || hz > 384000) throw new Error(unsupported)
  if (channels !== 1 && channels !== 2) throw new Error("Поддерживается только моно или стерео.")

  const { start, length } = job.settings
  const first = Math.round(start * hz)
  // Keep the same independent rounding of start and length as createStudioAnalysis.
  const end = first + Math.round(length * hz)
  const samples = Math.round(length * rate)
  if (end <= first || samples < 1) throw new Error(invalidRange)

  // Trim at the native rate first. Resampling the whole input would blend in adjacent samples.
  const filter = [
    "atrim=start_sample=" + first + ":end_sample=" + end,
    "asetpts=N/SR/TB", "aresample=" + rate,
    "apad=whole_len=" + samples, "atrim=end_sample=" + samples,
  ].join(",")
  // Count decoded samples on a second mono u8 output. Bit-rate estimates and container
  // durations are unreliable, especially for variable-rate MP3. Never buffer the whole track.
  let decoded = 0
  await run(process.env.VISUALIZER_FFMPEG || "ffmpeg", [
    "-nostdin", "-n", "-xerror", "-filter_threads", "1", ...input,
    "-map", "0:a:0", "-map_metadata", "-1", "-af", filter, "-c:a", "pcm_s16le", "-threads", "1",
    "-fflags", "+bitexact", "-f", "wav", target,
    "-map", "0:a:0", "-ac", "1", "-ar", String(hz), "-c:a", "pcm_u8", "-threads", "1", "-f", "u8", "pipe:1",
  ], signal, chunk => {
    decoded += chunk.length
    if (decoded > hz * maxSeconds) throw new Error(tooLong)
  })
  // Independent rounding can consume one extra frame when the selection ends at EOF.
  if (decoded < Math.min(end, Math.round((start + length) * hz))) throw new Error(invalidRange)
  // Bitexact PCM mono/stereo uses the standard 44-byte WAV header.
  if ((await lstat(target)).size !== 44 + samples * channels * 2) throw new Error(broken)
}

async function picture(input: string, target: string, side: number, signal: AbortSignal) {
  signal.throwIfAborted()
  const data = await readFile(await source(input, 20), { signal })
  const header = data.toString("latin1", 0, 12)
  if (!header.startsWith("\xff\xd8\xff") && !header.startsWith("\x89PNG\r\n\x1a\n")
    && !(header.startsWith("RIFF") && header.endsWith("WEBP"))) throw new Error(invalidImage)
  const previous = sharp.concurrency()
  let png: Buffer
  try {
    sharp.concurrency(Math.min(previous, 2))
    const image = sharp(data, { limitInputPixels: 50_000_000, failOn: "error" }).timeout({ seconds: 20 })
    const info = await image.metadata()
    if (!["png", "jpeg", "webp"].includes(info.format)) throw new Error(invalidImage)
    signal.throwIfAborted()
    png = await image.rotate().resize(side, side, { fit: "inside", withoutEnlargement: true }).png().toBuffer()
  } catch {
    signal.throwIfAborted()
    throw new Error(invalidImage)
  } finally {
    sharp.concurrency(previous)
  }
  signal.throwIfAborted()
  await writeFile(target, png, { flag: "wx", signal })
}

export async function prepareMedia(job: Sources, targetDir: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  const { start, length } = job.settings
  if (!Number.isFinite(start) || !Number.isFinite(length) || start < 0 || length < 1
    || start + length > maxSeconds + 1e-6) throw new Error(invalidRange)
  const directory = localPath(targetDir)
  if (!(await lstat(directory)).isDirectory()) throw new Error("Недоступна папка обработки.")
  const staging = await mkdtemp(join(directory, ".media-"))
  const created: string[] = []
  try {
    await audio(job, join(staging, "sound.wav"), signal)
    if (job.cover != null) await picture(job.cover, join(staging, "cover"), 2048, signal)
    if (job.logo != null) await picture(job.logo, join(staging, "logo"), 600, signal)
    for (const name of ["sound.wav", ...(job.cover ? ["cover"] : []), ...(job.logo ? ["logo"] : [])]) {
      signal.throwIfAborted()
      const dest = join(directory, name)
      await link(join(staging, name), dest)
      created.push(dest)
    }
    signal.throwIfAborted()
  } catch (error) {
    await Promise.allSettled(created.map(path => unlink(path)))
    throw error
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 2 })
  }
}
