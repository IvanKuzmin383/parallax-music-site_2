import { encodeWav } from "../tools-slowed-reverb-dsp"
import { parseWavFmtChunk } from "../wav-parse-stereo"
import { audioDuration } from "./audio-editor-duration"
import { activeStems, mixDuration, renderMix, type MasterParams, type Stem } from "./stem-engine"
import { crc32, maxZipBytes, readZip, writeZip, type ZipEntry } from "./stem-zip"

export const maxStems = 16
const rate = 44100
const maxSeconds = 8 * 60
const maxTrackBytes = 192 * 1024 ** 2
const maxProjectFrames = Math.floor(1024 ** 3 / 8) // Резервируем стерео float32 даже для моно.
const audioExtension = /\.(wav|wave|mp3|m4a|aac|ogg|oga|opus|flac|aiff?|webm)$/i
type Progress = (message: string) => void
type ImportResult = { items: { name: string; audio: AudioBuffer }[]; issues: string[] }

function basename(path: string) {
  const clean = path.split(/[\\/]/).pop()?.normalize("NFC").replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, "").trim()
  return clean || "Дорожка"
}

function zipName(track: Stem, index: number) {
  const label = basename(track.name).replace(audioExtension, "").replace(/^[. ]+|[. ]+$/g, "")
  return String(index + 1).padStart(2, "0") + " " + Array.from(label || "Дорожка").slice(0, 55).join("") + ".wav"
}

function checkLength(seconds: number, freeFrames: number) {
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > maxSeconds) {
    throw new Error("Нужна запись до 8 минут с известной длительностью.")
  }
  if (Math.ceil(seconds * rate) > freeFrames) throw new Error("В проекте больше 1 ГиБ звука. Удалите часть дорожек.")
}

async function decode(context: OfflineAudioContext, blob: Blob, freeFrames: number, signal: AbortSignal) {
  // У сжатых форматов объём файла не отражает размер декодированного сигнала.
  const url = URL.createObjectURL(blob)
  try {
    checkLength(await audioDuration(url), freeFrames)
  } finally {
    URL.revokeObjectURL(url)
  }
  signal.throwIfAborted()
  const data = await blob.arrayBuffer()
  signal.throwIfAborted()
  const wav = parseWavFmtChunk(new Uint8Array(data))
  if (wav && wav.numChannels > 2) throw new Error("Поддерживаются только моно и стерео.")
  const audio = await context.decodeAudioData(data)
  signal.throwIfAborted()
  if (audio.numberOfChannels > 2) throw new Error("Поддерживаются только моно и стерео.")
  checkLength(audio.duration, freeFrames)
  return audio
}

function issue(name: string, reason: unknown) {
  const detail = reason instanceof Error && !(reason instanceof DOMException)
    ? reason.message : "Браузер не смог открыть файл. Попробуйте WAV или MP3."
  return basename(name) + " - " + detail
}

export async function importStems(
  files: File[],
  existing: AudioBuffer[],
  progress: Progress,
  signal: AbortSignal,
): Promise<ImportResult> {
  signal.throwIfAborted()
  const items: ImportResult["items"] = []
  const issues: string[] = []
  let free = maxProjectFrames - existing.reduce((sum, buffer) => sum + buffer.length, 0)
  const context = new OfflineAudioContext(2, 1, rate)
  // Отдельно ограничиваем попытки чтения, включая повреждённые записи архива.
  let attempts = 0
  let bytes = 0
  outer: for (const file of files.slice(0, 64)) {
    signal.throwIfAborted()
    let entries: ZipEntry[]
    try {
      if (/\.zip$/i.test(file.name)) {
        progress("Открываем " + file.name)
        entries = (await readZip(file, maxTrackBytes, signal)).filter((entry) => audioExtension.test(entry.name))
        if (!entries.length) issues.push(file.name + " - в архиве нет аудиодорожек.")
      } else if (file.type.startsWith("audio/") || audioExtension.test(file.name)) {
        entries = [{ name: file.name, size: file.size, read: async () => file }]
      } else {
        issues.push(file.name + " - выберите аудио или ZIP.")
        continue
      }
    } catch (error) {
      signal.throwIfAborted()
      issues.push(issue(file.name, error))
      continue
    }
    for (const entry of entries) {
      signal.throwIfAborted()
      if (items.length + existing.length >= maxStems) {
        issues.push("В проекте может быть до 16 дорожек. Остальные файлы пропущены.")
        break outer
      }
      if (++attempts > 64) {
        issues.push("Достигнут предел в 64 файла за один импорт. Разделите выборку.")
        break outer
      }
      try {
        if (!entry.size || entry.size > maxTrackBytes) throw new Error("Нужен непустой файл до 192 МиБ.")
        if (bytes + entry.size > maxZipBytes) throw new Error("За один раз можно открыть до 1 ГиБ файлов.")
        bytes += entry.size
        const name = basename(entry.name)
        progress("Читаем дорожку " + (items.length + 1) + " · " + name)
        const blob = await entry.read(signal)
        signal.throwIfAborted()
        const audio = await decode(context, blob, free, signal)
        free -= audio.length
        items.push({ name, audio })
      } catch (error) {
        signal.throwIfAborted()
        issues.push(issue(entry.name, error))
      }
    }
  }
  if (files.length > 64) issues.push("Разбираем первые 64 файла за один импорт.")
  signal.throwIfAborted()
  return { items, issues }
}

// IEEE float сохраняет пики выше 0 dBFS для дальнейшей обработки в DAW.
// Чередуем каналы порциями и считаем CRC сразу, не читая весь WAV повторно.
export async function floatWav(audio: AudioBuffer, signal: AbortSignal) {
  signal.throwIfAborted()
  const header = new DataView(new ArrayBuffer(58))
  const size = audio.length * 8
  header.setUint32(0, 0x52494646) // RIFF
  header.setUint32(4, size + 50, true)
  header.setUint32(8, 0x57415645) // WAVE
  header.setUint32(12, 0x666d7420) // fmt
  header.setUint32(16, 18, true)
  header.setUint16(20, 3, true)
  header.setUint16(22, 2, true)
  header.setUint32(24, audio.sampleRate, true)
  header.setUint32(28, audio.sampleRate * 8, true)
  header.setUint16(32, 8, true)
  header.setUint16(34, 32, true)
  header.setUint32(38, 0x66616374) // fact
  header.setUint32(42, 4, true)
  header.setUint32(46, audio.length, true)
  header.setUint32(50, 0x64617461) // data
  header.setUint32(54, size, true)
  let checksum = crc32(new Uint8Array(header.buffer))
  const parts: BlobPart[] = [header.buffer]
  const left = audio.getChannelData(0)
  const right = audio.getChannelData(1)
  const step = 131072
  for (let start = 0; start < audio.length; start += step) {
    signal.throwIfAborted()
    const count = Math.min(step, audio.length - start)
    const block = new DataView(new ArrayBuffer(count * 8))
    for (let i = 0; i < count; i++) {
      block.setFloat32(i * 8, left[start + i], true)
      block.setFloat32(i * 8 + 4, right[start + i], true)
    }
    checksum = crc32(new Uint8Array(block.buffer), checksum)
    parts.push(block.buffer)
    if (parts.length % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  signal.throwIfAborted()
  return { data: new Blob(parts, { type: "audio/wav" }), checksum }
}

export async function exportMix(
  tracks: Stem[],
  master: MasterParams,
  format: "wav24" | "wav16" | "zip",
  progress: Progress,
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted()
  const active = activeStems(tracks)
  if (!active.length) throw new Error("Включите хотя бы одну дорожку.")
  const duration = mixDuration(tracks)
  if (format !== "zip") {
    progress("Сводим дорожки и применяем мастеринг")
    const audio = await renderMix(active, master, duration)
    signal.throwIfAborted()
    progress("Сохраняем WAV")
    return encodeWav(audio, format === "wav24" ? 24 : 16)
  }
  // Одинаковая длина всех файлов может заметно увеличить объём коротких партий.
  if ((Math.ceil(duration * rate) * 8 + 1024) * active.length > maxZipBytes) {
    throw new Error("ZIP превысит 1 ГиБ. Выгружайте дорожки группами через Solo.")
  }
  const entries = []
  for (const [index, track] of active.entries()) {
    signal.throwIfAborted()
    progress("Дорожка " + (index + 1) + " из " + active.length + " · " + track.name)
    const audio = await renderMix([track], null, duration)
    const file = await floatWav(audio, signal)
    entries.push({ name: zipName(track, index), ...file })
  }
  signal.throwIfAborted()
  progress("Собираем архив")
  return writeZip(entries)
}
