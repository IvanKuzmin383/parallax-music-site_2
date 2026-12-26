import {
  COVER_HEIC_ERROR,
  COVER_REQUIRED_PX,
  isHeicCoverFile,
  isLikelyWavFile,
  validateCoverFileClient,
} from "@/lib/cabinet-upload-client"
import { MAX_CABINET_WAV_BYTES, MAX_CABINET_WAV_MB, MAX_RELEASE_WAV_MIB, RELEASE_WAV_LIMIT_BYTES } from "@/lib/cabinet-wav-upload-limits"
import { encodeWav } from "@/lib/tools-slowed-reverb-dsp"
import { parseWavFmtChunk } from "@/lib/wav-parse-stereo"
import { validateWavFormat } from "@/lib/wav-validation"
import { checkDuration } from "./audio-editor-duration"

const rate = 44100

function baseName(file: File) {
  return file.name.replace(/\.[^.]+$/, "") || "release"
}

function checkWav(file: File, bytes: Uint8Array) {
  const formatError = validateWavFormat(bytes)
  if (formatError) return formatError
  if (!isLikelyWavFile(file)) return "У WAV неверное расширение. Сохраните копию с расширением .wav."
  if (file.size >= RELEASE_WAV_LIMIT_BYTES) return `Для выпуска нужен файл меньше ${MAX_RELEASE_WAV_MIB} МиБ. Попробуйте 16 бит или сократите запись.`
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const end = view.getUint32(4, true) + 8
  if (end > file.size) return "WAV обрывается до конца записи. Проверьте исходный файл."
  for (let i = 12; i + 8 <= end; ) {
    const size = view.getUint32(i + 4, true)
    if (i + 8 + size > end) break
    if (view.getUint32(i) === 0x64617461 && size > 0) return null // data
    i += 8 + size + (size & 1)
  }
  return "В WAV нет целого блока данных. Проверьте исходный файл."
}

// Приблизительная интегральная громкость для моно/стерео, K-взвешивание при 44,1 кГц.
// Окна 400 мс с шагом 100 мс, абсолютный и относительный пороги.
export function measureReleaseAudio(buffer: AudioBuffer) {
  const step = rate / 10
  const powers = new Float64Array(Math.ceil(buffer.length / step))
  let peak = 0
  let first = buffer.length
  let last = -1
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel)
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i]
      const amplitude = Math.abs(x)
      peak = Math.max(peak, amplitude)
      if (amplitude > 0.001) {
        first = Math.min(first, i)
        last = Math.max(last, i)
      }
      const y = 1.53084123 * x - 2.65097999 * x1 + 1.16907908 * x2 + 1.66365511 * y1 - 0.71259543 * y2
      const z = y - 2 * y1 + y2 + 1.98916967 * z1 - 0.98919904 * z2
      powers[Math.floor(i / step)] += z * z
      x2 = x1
      x1 = x
      y2 = y1
      y1 = y
      z2 = z1
      z1 = z
    }
  }
  const blocks: number[] = []
  for (let i = 0; (i + 4) * step <= buffer.length; i++) {
    const power = (powers[i] + powers[i + 1] + powers[i + 2] + powers[i + 3]) / (4 * step)
    if (-0.691 + 10 * Math.log10(power) > -70) blocks.push(power)
  }
  const mean = (a: number[]) => a.reduce((sum, p) => sum + p, 0) / a.length
  const gate = mean(blocks) / 10
  const lufs = -0.691 + 10 * Math.log10(mean(blocks.filter((p) => p > gate)))
  return {
    peakDb: peak > 0 ? 20 * Math.log10(peak) : null,
    lufs: buffer.numberOfChannels <= 2 && Number.isFinite(lufs) ? lufs : null,
    intro: first / rate,
    outro: (buffer.length - last - 1) / rate,
    silent: last < 0,
  }
}

export async function inspectReleaseAudio(file: File) {
  if (!file.size || file.size > MAX_CABINET_WAV_BYTES) throw new Error(`Выберите непустой аудиофайл до ${MAX_CABINET_WAV_MB} МиБ.`)
  if (!isLikelyWavFile(file)) await checkDuration(file, 12)
  const data = await file.arrayBuffer()
  const bytes = new Uint8Array(data)
  const format = parseWavFmtChunk(bytes)
  const issue = format || isLikelyWavFile(file)
    ? checkWav(file, bytes)
    : "Для загрузки нужен WAV PCM. Сохраните копию с частотой 44 100 Гц."
  // decodeAudioData приводит к частоте контекста и забирает исходный ArrayBuffer.
  const context = new OfflineAudioContext(2, 1, rate)
  const buffer = await context.decodeAudioData(data).catch(() => {
    throw new Error("Браузер не смог прочитать звук. Проверьте файл или выберите другой формат.")
  })
  if (!buffer.length) throw new Error("Файл не содержит аудио.")
  return { file, buffer, format, issue, levels: measureReleaseAudio(buffer) }
}

export type CheckedAudio = Awaited<ReturnType<typeof inspectReleaseAudio>>

export async function exportReleaseWav(input: CheckedAudio, bits: 16 | 24) {
  let { buffer } = input
  if (44 + buffer.length * 2 * bits / 8 >= RELEASE_WAV_LIMIT_BYTES) {
    throw new Error(`Для выпуска нужен файл меньше ${MAX_RELEASE_WAV_MIB} МиБ. ${bits === 24 ? "Попробуйте 16 бит." : "Сократите запись."}`)
  }
  if (buffer.numberOfChannels !== 2) {
    const context = new OfflineAudioContext(2, buffer.length, rate)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    source.start()
    buffer = await context.startRendering()
  }
  const blob = encodeWav(buffer, bits)
  const file = new File([blob], baseName(input.file) + "-44100-" + bits + ".wav", { type: blob.type })
  const issue = checkWav(file, new Uint8Array(await file.arrayBuffer()))
  if (issue) throw new Error(issue)
  return file
}

async function coverImage(file: File) {
  const url = URL.createObjectURL(file)
  const image = new Image()
  try {
    image.src = url
    await image.decode()
    return image
  } catch {
    throw new Error("Не удалось открыть изображение. Выберите JPEG, PNG или WebP.")
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function inspectReleaseCover(file: File) {
  if (isHeicCoverFile(file)) throw new Error(COVER_HEIC_ERROR)
  if (!file.size || file.size > 40 * 1024 * 1024) throw new Error("Для обработки выберите изображение до 40 МиБ.")
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const signature = (a: number, b: number) => String.fromCharCode(...header.slice(a, b))
  const png = signature(0, 8) === "\x89PNG\r\n\x1a\n"
  const jpeg = signature(0, 3) === "\xff\xd8\xff"
  const webp = signature(0, 4) === "RIFF" && signature(8, 12) === "WEBP"
  if (!png && !jpeg && !webp) throw new Error("Выберите JPEG, PNG или WebP.")
  const image = await coverImage(file)
  const width = image.naturalWidth, height = image.naturalHeight
  const issue = webp
    ? "Для выпуска сохраните WebP как JPEG или PNG."
    : await validateCoverFileClient(file)
  return { file, width, height, issue }
}

export type CheckedCover = Awaited<ReturnType<typeof inspectReleaseCover>>

export async function exportReleaseCover(input: CheckedCover, crop: boolean, type: "jpeg" | "png") {
  const image = await coverImage(input.file)
  const canvas = document.createElement("canvas")
  const size = COVER_REQUIRED_PX
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Браузер не поддерживает обработку обложки.")
  const scale = size / (crop ? Math.min(input.width, input.height) : Math.max(input.width, input.height))
  const w = input.width * scale, h = input.height * scale
  ctx.fillStyle = "#000"
  ctx.fillRect(0, 0, size, size)
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(image, (size - w) / 2, (size - h) / 2, w, h)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/" + type, 0.95))
  canvas.width = canvas.height = 0
  if (!blob) throw new Error("Не удалось подготовить копию. Попробуйте JPEG.")
  const file = new File([blob], baseName(input.file) + "-3000." + type, { type: blob.type })
  const issue = await validateCoverFileClient(file)
  if (issue) throw new Error(issue + (type === "png" ? " Попробуйте JPEG." : ""))
  return file
}
