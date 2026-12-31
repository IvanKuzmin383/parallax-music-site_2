import { encodeWav } from "../tools-slowed-reverb-dsp"

export type Cut = { start: number; end: number; fadeIn: number; fadeOut: number }

export function trimAudio(
  audio: Pick<AudioBuffer, "sampleRate" | "numberOfChannels" | "duration" | "length" | "getChannelData">,
  cut: Cut,
): Blob {
  const { sampleRate, numberOfChannels } = audio
  const from = Math.round(cut.start * sampleRate)
  // Include all samples when the end field is rounded to milliseconds.
  const to = cut.end >= Number(audio.duration.toFixed(3))
    ? audio.length
    : Math.round(cut.end * sampleRate)
  const length = to - from
  if (!Object.values(cut).every(Number.isFinite) || from < 0 || length < 1 ||
      cut.end > Number(audio.duration.toFixed(3)) || cut.fadeIn < 0 || cut.fadeOut < 0 ||
      cut.fadeIn + cut.fadeOut > cut.end - cut.start + 1e-6) {
    throw new Error("Проверьте границы и длительность плавных переходов")
  }
  const fadeIn = Math.min(length, Math.round(cut.fadeIn * sampleRate))
  const fadeOut = Math.min(length, Math.round(cut.fadeOut * sampleRate))
  return encodeWav({
    sampleRate,
    numberOfChannels,
    length,
    getChannelData: (channel) => {
      const part = audio.getChannelData(channel).subarray(from, to)
      if (!fadeIn && !fadeOut) return part
      const samples = part.slice()
      for (let i = 0; i < fadeIn; i++) samples[i] *= i / fadeIn
      for (let i = 0; i < fadeOut; i++) samples[length - 1 - i] *= i / fadeOut
      return samples
    },
  })
}
