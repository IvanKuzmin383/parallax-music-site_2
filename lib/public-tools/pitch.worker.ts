import { encodeWav } from "../tools-slowed-reverb-dsp"
import { shiftPitch } from "./pitch-shift"

export type PitchRequest = { channels: Float32Array[]; sampleRate: number; steps: number }
export type PitchResponse = { percent: number } | { wav: Blob } | { error: true }

self.onmessage = ({ data }: MessageEvent<PitchRequest>) => {
  try {
    const { channels, sampleRate, steps } = data
    const output = shiftPitch(channels, sampleRate, steps, (percent) => {
      self.postMessage({ percent } satisfies PitchResponse)
    })
    const wav = encodeWav({
      sampleRate,
      numberOfChannels: output.length,
      length: output[0].length,
      getChannelData: (channel) => output[channel],
    })
    self.postMessage({ wav } satisfies PitchResponse)
  } catch {
    self.postMessage({ error: true } satisfies PitchResponse)
  }
}
