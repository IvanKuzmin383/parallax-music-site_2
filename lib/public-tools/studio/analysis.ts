import { createFFT } from "../fft"

/** 64 полосы от 35 Гц до 16 кГц. Знак сохраняется только у осциллограммы. */
export type AudioFrame = {
  spectrum: Float32Array
  wave: Float32Array
  bass: number
  mid: number
  high: number
  energy: number
  hit: number
  left: number
  right: number
}

type Levels = Omit<AudioFrame, "wave" | "hit">
const fps = 30
const bands = 64
const windowSize = 4096
const fftSize = 8192
const { cos, reversed, transform } = createFFT(fftSize)
const hann = Float64Array.from({ length: windowSize }, (_, i) => .5 - .5 * cos[2 * i])
const clamp = (x: number) => Math.min(1, Math.max(0, x))
const meter = (rms: number) => clamp(Math.log1p(9 * rms) / Math.LN10)
const history = Math.ceil(fps * .35)
const lag = Math.round(fps * .067)
const attack = 1 - Math.exp(-(1 / fps) / .017)
const release = 1 - Math.exp(-(1 / fps) / .092)
const vu = 1 - Math.exp(-1 / (fps * .072))
const decay = Math.exp(-1 / (fps * .078))

function follow(value: number, next: number) {
  return value + (next - value) * (next > value ? attack : release)
}

function copy(frame: AudioFrame): AudioFrame {
  return { ...frame, spectrum: frame.spectrum.slice(), wave: frame.wave.slice() }
}

/** Время относительно выбранного отрывка. На его границах дополняем окно нулями. */
export function createStudioAnalysis(
  buffer: AudioBuffer, startSeconds: number, durationSeconds: number,
): (seconds: number) => AudioFrame {
  const { sampleRate } = buffer
  if (![sampleRate, startSeconds, durationSeconds].every(Number.isFinite)
    || sampleRate <= 0 || startSeconds < 0 || durationSeconds <= 0) {
    throw new RangeError("Проверьте частоту дискретизации и границы фрагмента.")
  }
  const start = Math.round(startSeconds * sampleRate)
  const end = start + Math.round(durationSeconds * sampleRate)
  const last = Math.max(0, Math.ceil(durationSeconds * fps - 1e-8) - 1)
  const center = (i: number) => Math.round((i + .5) * sampleRate / fps)
  const radius = Math.max(1, Math.round(sampleRate * .02))
  const hz = sampleRate / fftSize
  const top = Math.min(16000, sampleRate / 2 - hz)
  const edges = Float64Array.from({ length: bands + 1 }, (_, i) => .5 + 35 * (top / 35) ** (i / bands) / hz)
  const re = new Float64Array(fftSize), im = new Float64Array(fftSize)
  const power = new Float64Array(fftSize / 2 + 1)

  // Кольцевой кэш содержит измерения, без копий звука и спектров полного разрешения.
  const cache = new Array<Levels & { index: number }>(128)
  let previous: AudioFrame | undefined
  let previousIndex = -1

  function raw(index: number, left: Float32Array, right: Float32Array): Levels {
    const slot = index % cache.length
    const saved = cache[slot]
    if (saved?.index === index) return saved

    // Два вещественных сигнала в одном комплексном БПФ. Зеркальные бины
    // сохраняют мощность обоих каналов даже при противоположной фазе.
    const pos = center(index)
    const from = pos - windowSize / 2
    re.fill(0)
    im.fill(0)
    for (let i = Math.max(0, -from); i < Math.min(windowSize, left.length - from); i++) {
      const k = reversed[i]
      re[k] = left[from + i] * hann[i]
      im[k] = right[from + i] * hann[i]
    }
    transform(re, im)
    let bass = 0, mid = 0, high = 0
    for (let k = 1; k < fftSize / 2; k++) {
      const j = fftSize - k
      const value = (re[k] ** 2 + im[k] ** 2 + re[j] ** 2 + im[j] ** 2)
        / (2 * fftSize * windowSize * .375)
      power[k] = value
      const frequency = k * hz
      if (frequency < 25) continue
      if (frequency < 180) bass += value
      else if (frequency < 2800) mid += value
      else if (frequency <= 16000) high += value
    }

    // Дробные границы особенно важны в узких низкочастотных полосах.
    const spectrum = new Float32Array(bands)
    for (let i = 0; i < bands; i++) {
      const a = edges[i], b = edges[i + 1]
      let sum = 0
      for (let k = Math.floor(a); k < b; k++) {
        sum += power[k] * (Math.min(k + 1, b) - Math.max(k, a))
      }
      spectrum[i] = clamp(Math.max(0, Math.sqrt(2 * sum) - .0002) ** .38)
    }

    let l2 = 0, r2 = 0
    for (let k = Math.max(0, pos - radius); k < Math.min(left.length, pos + radius); k++) {
      l2 += left[k] ** 2
      r2 += right[k] ** 2
    }
    const result = {
      index, spectrum,
      bass: meter(Math.sqrt(bass)),
      mid: meter(Math.sqrt(mid)),
      high: meter(Math.sqrt(high)),
      left: meter(Math.sqrt(l2 / (2 * radius))),
      right: meter(Math.sqrt(r2 / (2 * radius))),
      energy: meter(Math.sqrt((l2 + r2) / (4 * radius))),
    }
    cache[slot] = result
    return result
  }

  return seconds => {
    const index = Math.min(last, Math.max(0, Math.floor((seconds || 0) * fps + 1e-8)))
    if (previous && previousIndex === index) return copy(previous)

    // При запуске AudioBufferSourceNode старые представления могут отсоединиться.
    // Берём свежие представления, subarray не копирует запись.
    const left = buffer.getChannelData(0).subarray(start, end)
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1).subarray(start, end) : left
    const spectrum = new Float32Array(bands)
    let bass = 0, mid = 0, high = 0, energy = 0, hit = 0, l = 0, r = 0
    // У каждого кадра одинаковая конечная история при поиске и последовательном экспорте.
    for (let i = Math.max(0, index - history); i <= index; i++) {
      const now = raw(i, left, right)
      const prev = raw(Math.max(0, i - lag), left, right)
      const onset = Math.max(0, now.bass - prev.bass) * 1.7
        + Math.max(0, now.mid - prev.mid) + Math.max(0, now.high - prev.high) * .5
      hit = Math.max(hit * decay, clamp((onset - .046) * 1.28))
      bass = follow(bass, now.bass)
      mid = follow(mid, now.mid)
      high = follow(high, now.high)
      energy = follow(energy, now.energy)
      l += (now.left - l) * vu
      r += (now.right - r) * vu
      for (let j = 0; j < bands; j++) spectrum[j] = follow(spectrum[j], now.spectrum[j])
    }

    const trace = l >= r ? left : right
    const wave = new Float32Array(256)
    const from = center(index) - wave.length / 2
    for (let i = 0; i < wave.length; i++) wave[i] = Math.min(1, Math.max(-1, trace[from + i] ?? 0))
    previousIndex = index
    previous = { spectrum, wave, bass, mid, high, energy, hit, left: l, right: r }
    return copy(previous)
  }
}
