import { createFFT } from "./fft"

export type VisualizerFrame = {
  bands: Float32Array
  bass: number
  level: number
  wave: Float32Array
}

const size = 8192
const bandCount = 48
const waveCount = 128
const fft = createFFT(size)
const hann = fft.cos.map(cos => .5 - .5 * cos)
const clamp = (v: number) => Math.min(1, Math.max(-1, v))

// Display scale for the instantaneous meters. The square root of RMS keeps
// quieter beats visible while retaining contrast on heavily limited recordings.
function levelFromPower(power: number) {
  return Math.min(1, Math.sqrt(Math.sqrt(power) * 2))
}

type Input = Pick<AudioBuffer, "numberOfChannels" | "sampleRate" | "getChannelData" | "length">

export function createVisualizerMeter(buffer: Input) {
  const { sampleRate, length } = buffer
  const stereo = buffer.numberOfChannels === 2
  const x = new Float64Array(size), y = new Float64Array(size)
  const low = 30, high = Math.min(16000, sampleRate / 2)
  const first = Math.ceil(low * size / sampleRate)
  const last = Math.min(size / 2 - 1, Math.floor(high * size / sampleRate))
  const bassEnd = Math.floor(160 * size / sampleRate)
  // Smooth the boundaries of adjacent bands. Precompute this mapping once
  // per audio file, independently of its duration.
  const positions = new Float32Array(last + 1)
  for (let k = first; k <= last; k++) {
    positions[k] = (bandCount - 1) * Math.log(k * sampleRate / size / low) / Math.log(high / low)
  }
  // An 8K Hann window gives useful low-frequency resolution. A much shorter
  // 16 ms interval supplies the waveform and the fast, full-band level.
  const step = Math.max(1, Math.round(.016 * sampleRate / waveCount))
  const width = step * waveCount
  const channelCount = stereo ? 2 : 1
  const normalization = 1 / (size * size * .375 * channelCount)

  return (absoluteSeconds: number): VisualizerFrame => {
    const centre = Math.max(0, Math.min(length, Math.round((absoluteSeconds || 0) * sampleRate)))
    // Starting a Web Audio source may detach previous getChannelData views.
    const left = buffer.getChannelData(0)
    const right = stereo ? buffer.getChannelData(1) : null
    const bands = new Float32Array(bandCount)
    const wave = new Float32Array(waveCount)
    let leftPower = 0, rightPower = 0
    const start = centre - width / 2
    for (let i = Math.max(0, start); i < Math.min(length, start + width); i++) {
      leftPower += left[i] * left[i]
      if (right) rightPower += right[i] * right[i]
    }
    const level = levelFromPower((leftPower + rightPower) / (width * channelCount))
    // Use one physical channel so a phase-inverted stereo pair stays visible.
    const channel = right && rightPower > leftPower ? right : left
    for (let i = 0; i < waveCount; i++) {
      const from = start + i * step
      let sum = 0
      for (let j = Math.max(0, from); j < Math.min(length, from + step); j++) sum += channel[j]
      wave[i] = clamp(sum / step)
    }

    // Pack stereo in a single complex transform. Summing the powers of
    // mirrored bins gives the energy of both channels without cancellation.
    for (let i = 0; i < size; i++) {
      const j = centre - size / 2 + i
      const valid = j >= 0 && j < length
      x[fft.reversed[i]] = valid ? left[j] * hann[i] : 0
      y[fft.reversed[i]] = valid && right ? right[j] * hann[i] : 0
    }
    fft.transform(x, y)
    let bassPower = 0
    for (let k = first; k <= last; k++) {
      const j = size - k
      const power = (x[k] ** 2 + y[k] ** 2 + x[j] ** 2 + y[j] ** 2) * normalization
      if (k <= bassEnd) bassPower += power
      const lower = Math.floor(positions[k])
      const weight = positions[k] - lower
      bands[lower] += power * (1 - weight)
      if (lower + 1 < bandCount) bands[lower + 1] += power * weight
    }
    // Logarithmic display in the range -66 to -3 dBFS.
    for (let i = 0; i < bandCount; i++) {
      bands[i] = Math.min(1, Math.max(0, (10 * Math.log10(bands[i]) + 66) / 63))
    }
    return { bands, bass: levelFromPower(bassPower), level, wave }
  }
}
