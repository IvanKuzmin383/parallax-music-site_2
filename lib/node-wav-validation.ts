import { stat } from "node:fs/promises"
import { validateWavFormatPrefix, type WavProfile } from "@/lib/wav-validation"
import { readFilePrefix } from "@/lib/node-streaming-multipart"

const DEFAULT_PREFIX_STEPS = [512 * 1024, 2 * 1024 * 1024, 8 * 1024 * 1024] as const

const INVALID_WAV_ERROR =
  "В файле нет корректного заголовка RIFF/WAVE - это не WAV или файл повреждён. Нужен несжатый WAV (PCM), 44.1 kHz (44100 Hz), 16 или 24 bit."

function hasRiffWaveHeader(buf: Buffer): boolean {
  if (buf.length < 12) return false
  return (
    String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) === "RIFF" &&
    String.fromCharCode(buf[8], buf[9], buf[10], buf[11]) === "WAVE"
  )
}

/**
 * Пошаговая валидация WAV без чтения всего файла в память.
 * Для проверки data достаточно его заголовка и полного размера файла.
 */
export async function validateWavFormatFromFilePath(
  filePath: string,
  prefixSteps: readonly number[] = DEFAULT_PREFIX_STEPS,
  profile: WavProfile = "release"
): Promise<string | null> {
  const { size } = await stat(filePath)
  if (size < 44) return INVALID_WAV_ERROR
  for (const maxBytes of prefixSteps) {
    const prefix = await readFilePrefix(filePath, Math.min(size, maxBytes))
    if (prefix.length < 12) continue
    if (!hasRiffWaveHeader(prefix)) return INVALID_WAV_ERROR
    const result = validateWavFormatPrefix(prefix, size, profile)
    if (result !== undefined) return result
  }
  return "В начале WAV не найдены заголовки fmt и data. Пересохраните файл."
}
