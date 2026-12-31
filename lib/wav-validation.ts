import {
  checkWavData, INVALID_WAV_DATA, isReleaseWavDepth, parseWavFmtChunk, validateWavChannels, WAV_MONO_NOT_ALLOWED_ERROR,
} from "@/lib/wav-parse-stereo"

/** Допустима только частота CD: 44100 Hz */
export const ALLOWED_WAV_SAMPLE_RATES = new Set([44100])

export { WAV_MONO_NOT_ALLOWED_ERROR }

export function describeSampleRateHz(hz: number): string {
  if (hz === 44100) return "44.1 kHz (44100 Hz)"
  if (hz === 48000) return "48 kHz (48000 Hz)"
  return `${hz} Hz`
}

export function validateWavFormat(audioBuffer: Uint8Array): string | null {
  const error = validateWavFormatPrefix(audioBuffer, audioBuffer.byteLength)
  return error === undefined ? INVALID_WAV_DATA : error
}

export type WavProfile = "release" | "mastering" | "online-mastering"

/** undefined запрашивает больше заголовков. Для мастеринга сохраняем его профиль формата. */
export function validateWavFormatPrefix(
  audioBuffer: Uint8Array,
  fileSize: number,
  profile: WavProfile = "release"
): string | null | undefined {
  if (fileSize < 44) {
    return "Некорректный WAV-файл: слишком маленький размер."
  }

  const parsed = parseWavFmtChunk(audioBuffer)
  if (!parsed) {
    if (audioBuffer.byteLength < fileSize) return undefined
    return "В файле нет корректного заголовка RIFF/WAVE - это не WAV или файл повреждён. Нужен несжатый WAV (PCM), 44.1 kHz (44100 Hz), 16 или 24 bit."
  }

  const { audioFormat, numChannels, sampleRate, bitsPerSample } = parsed

  // Браузер кодирует PCM с частотой AudioContext и сохраняет каналы исходника, включая моно.
  if (profile === "online-mastering") {
    const depths = [8, 16, 24, 32]
    if (audioFormat !== 1 || !sampleRate || !numChannels || !depths.includes(bitsPerSample) ||
        !depths.includes(parsed.validBitsPerSample ?? bitsPerSample)) {
      return INVALID_WAV_DATA
    }
    return checkWavData(audioBuffer, fileSize, parsed)
  }

  if (profile === "mastering") {
    const channelError = audioFormat === 1 ? validateWavChannels(numChannels) : null
    return channelError ?? checkWavData(audioBuffer, fileSize, parsed)
  }

  if (audioFormat !== 1) {
    return `В файле не PCM, а другой формат (код ${audioFormat}, ожидается 1 - несжатый PCM). Нужен WAV PCM, 44.1 kHz (44100 Hz), 16 или 24 bit.`
  }

  const channelError = validateWavChannels(numChannels)
  if (channelError) {
    return channelError
  }

  const badRate = !ALLOWED_WAV_SAMPLE_RATES.has(sampleRate)
  const badBits = !isReleaseWavDepth(parsed)

  if (badRate || badBits) {
    const actual: string[] = []
    const needed: string[] = []
    if (badRate) {
      actual.push(`частота ${describeSampleRateHz(sampleRate)}`)
      needed.push("44.1 kHz (44100 Hz)")
    }
    if (badBits) {
      actual.push(parsed.validBitsPerSample && parsed.validBitsPerSample !== bitsPerSample
        ? `значащих бит ${parsed.validBitsPerSample} из ${bitsPerSample}`
        : `разрядность ${bitsPerSample} bit`)
      needed.push("16 или 24 bit")
    }
    return `Параметры файла не подходят. В файле: ${actual.join(", ")}. Нужно: ${needed.join(", ")}.`
  }

  return checkWavData(audioBuffer, fileSize, parsed)
}
