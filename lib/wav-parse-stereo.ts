import { WAV_FILE_READ_ERROR } from "@/lib/cabinet-upload-client"

/** Mono (1 канал) не принимается; стерео и многоканальные WAV (2+) разрешены */
export const WAV_MONO_NOT_ALLOWED_ERROR =
  "Аудиофайл монофонический (mono, 1 канал). Загружайте WAV со стерео или многоканальной разводкой (от 2 каналов: стерео, 5.1 и т.д.)."

export type ParsedWavFmt = {
  /** Код кодека. Для подтверждённого PCM в WAVE_FORMAT_EXTENSIBLE тоже равен 1. */
  audioFormat: number
  numChannels: number
  sampleRate: number
  bitsPerSample: number
  blockAlign: number
  validBitsPerSample?: number
}

// KSDATAFORMAT_SUBTYPE_PCM в порядке байтов WAV. Первый DWORD не определяет весь GUID.
const PCM_SUBTYPE = [1, 0, 0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71]

/** Первые 16 или 40 байт тела fmt. size - полный размер блока из заголовка RIFF. */
export function parseWavFmtBody(data: Uint8Array, size: number): ParsedWavFmt | null {
  if (size < 16 || data.length < 16) return null
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const fmt = {
    audioFormat: view.getUint16(0, true),
    numChannels: view.getUint16(2, true),
    sampleRate: view.getUint32(4, true),
    blockAlign: view.getUint16(12, true),
    bitsPerSample: view.getUint16(14, true),
  }
  if (fmt.audioFormat !== 0xfffe) return fmt
  if (size < 40 || data.length < 40 || view.getUint16(16, true) !== size - 18) return null
  if (!PCM_SUBTYPE.every((byte, i) => data[24 + i] === byte)) return fmt

  const validBitsPerSample = view.getUint16(18, true)
  if (!validBitsPerSample || validBitsPerSample > fmt.bitsPerSample || fmt.bitsPerSample % 8 ||
      !fmt.sampleRate || !fmt.numChannels || fmt.blockAlign !== fmt.numChannels * fmt.bitsPerSample / 8 ||
      view.getUint32(8, true) !== fmt.sampleRate * fmt.blockAlign) return null

  // Нулевая маска означает, что расположение каналов не задано.
  let mask = view.getUint32(20, true)
  if (mask) {
    let channels = 0
    for (; mask; mask &= mask - 1) channels++
    if (channels !== fmt.numChannels) return null
  }
  return { ...fmt, audioFormat: 1, validBitsPerSample }
}

export function isReleaseWavDepth(fmt: ParsedWavFmt): boolean {
  const supported = (bits: number) => bits === 16 || bits === 24
  return supported(fmt.bitsPerSample) && supported(fmt.validBitsPerSample ?? fmt.bitsPerSample)
}

export function hasWholePcmFrames(format: ParsedWavFmt, size: number): boolean {
  const expected = format.numChannels * Math.ceil(format.bitsPerSample / 8)
  return expected > 0 && format.blockAlign === expected && size > 0 && size % expected === 0
}

function isWave(view: DataView): boolean {
  return view.byteLength >= 12 && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57415645
}

/** RIFF выравнивает нечётные блоки по границе двух байт. */
function* chunks(view: DataView) {
  const end = Math.min(view.byteLength, view.getUint32(4, true) + 8)
  for (let offset = 12; offset + 8 <= end; ) {
    const size = view.getUint32(offset + 4, true)
    yield { id: view.getUint32(offset), start: offset + 8, size }
    offset += 8 + size + (size & 1)
  }
}

/** Поля fmt можно прочитать до попадания заголовка data в префикс. */
export function parseWavFmtChunk(data: Uint8Array): ParsedWavFmt | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (!isWave(view)) return null
  for (const { id, start, size } of chunks(view)) {
    if (id !== 0x666d7420) continue // fmt
    if (start + size + (size & 1) > view.getUint32(4, true) + 8) return null
    return parseWavFmtBody(data.subarray(start, start + size), size)
  }
  return null
}

export const INVALID_WAV_DATA = "В WAV нет целого блока данных. Проверьте исходный файл."

/** undefined означает, что следующего заголовка нет в префиксе. Сэмплы не читаются. */
export function checkWavData(
  data: Uint8Array,
  fileSize: number,
  format: ParsedWavFmt,
): string | null | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (!isWave(view)) return INVALID_WAV_DATA
  const end = view.getUint32(4, true) + 8
  if (end > fileSize) return "WAV обрывается до конца записи. Проверьте исходный файл."
  let seenFormat = false
  for (const { id, start, size } of chunks(view)) {
    if (start + size + (size & 1) > end) return INVALID_WAV_DATA
    if (id === 0x666d7420) { // fmt
      if (seenFormat) return INVALID_WAV_DATA
      seenFormat = true
    }
    if (id !== 0x64617461) continue // data
    if (!seenFormat) return INVALID_WAV_DATA
    if (!size) return "Файл WAV не содержит аудио."
    if (format.audioFormat === 1 && !hasWholePcmFrames(format, size)) {
      return "Некорректный размер аудиокадра или неполный кадр в WAV."
    }
    return null
  }
  return data.byteLength < end ? undefined : INVALID_WAV_DATA
}

export function validateWavChannels(numChannels: number): string | null {
  if (numChannels < 2) {
    return WAV_MONO_NOT_ALLOWED_ERROR
  }
  return null
}

/**
 * Проверка по префиксу файла (для браузера до отправки на сервер).
 * Возвращает ошибку или null, если по префиксу нельзя судить (нет fmt / не WAV PCM).
 */
export function validateWavStereoFromPrefix(data: Uint8Array, fileSize?: number): string | null {
  const parsed = parseWavFmtChunk(data)
  if (!parsed) return null
  const channelError = parsed.audioFormat === 1 ? validateWavChannels(parsed.numChannels) : null
  if (channelError || fileSize === undefined) return channelError
  return checkWavData(data, fileSize, parsed) ?? null
}

const DEFAULT_PREFIX_BYTES = 512 * 1024

/** Асинхронная проверка выбранного пользователем WAV (читается только начало файла). */
export async function checkWavFileIsStereo(file: File, prefixBytes = DEFAULT_PREFIX_BYTES): Promise<string | null> {
  const n = Math.min(prefixBytes, file.size)
  if (n < 12) {
    return null
  }
  try {
    const buf = await file.slice(0, n).arrayBuffer()
    return validateWavStereoFromPrefix(new Uint8Array(buf), file.size)
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotReadableError") {
      return WAV_FILE_READ_ERROR
    }
    throw err
  }
}
