/** One shared set of grain offsets keeps the channels of a stereo mix aligned. */
export function shiftPitch(
  input: Float32Array[],
  sampleRate: number,
  steps: number,
  report?: (percent: number) => void,
): Float32Array<ArrayBuffer>[] {
  const size = input[0]?.length
  if (!size || !input.every((ch) => ch.length === size) ||
      !Number.isFinite(sampleRate) || sampleRate < 8000 ||
      !Number.isInteger(steps) || Math.abs(steps) > 12) {
    throw new Error("Проверьте параметры аудио и число полутонов")
  }
  if (!steps || size < 8) return input.map((ch) => ch.slice())

  // WSOLA: advance on the original timeline, changing only the reading
  // speed *within* overlapping grains. No accumulated rounding of duration.
  const ratio = 2 ** (steps / 12)
  const hop = Math.min(Math.round(sampleRate * 0.026), Math.floor(size / 4))
  const radius = Math.round(sampleRate * 0.012)
  const output = input.map(() => new Float32Array(size))
  const fade = Float32Array.from({ length: hop }, (_, i) =>
    0.5 - 0.5 * Math.cos(Math.PI * i / (hop - 1)),
  )

  // Each grain starts at a whole sample. Precompute the fractional offsets
  // and a band-limited interpolator once, including anti-aliasing for upshifts.
  const offsets = Int32Array.from({ length: hop * 2 }, (_, i) => Math.floor(i * ratio))
  const half = 12
  const taps = half * 2
  const kernel = new Float32Array(hop * 2 * taps)
  const cutoff = Math.min(1, 1 / ratio)
  for (let i = 0; i < offsets.length; i++) {
    let sum = 0
    for (let k = 0; k < taps; k++) {
      const t = offsets[i] + k - half + 1 - i * ratio
      const x = t * Math.PI * cutoff
      const w = 0.5 + 0.5 * Math.cos(t * Math.PI / half)
      const weight = (x === 0 ? 1 : Math.sin(x) / x) * w
      kernel[i * taps + k] = weight
      sum += weight
    }
    for (let k = 0; k < taps; k++) kernel[i * taps + k] /= sum
  }

  let progress = 0
  for (let start = 0; start < size; start += hop) {
    const count = Math.min(2 * hop, size - start)
    const limit = size - offsets[count - 1] - 1
    const center = Math.max(0, Math.min(limit, start + Math.round((1 - ratio) * count / 2)))
    let src = start === 0 ? 0 : center
    if (start > 0) {
      // Match the preceding tail by normalized correlation on the louder
      // channel. Coarse search, then refine within a few samples.
      const overlap = Math.min(count, hop)
      let loudest = 0
      let level = 0
      for (let c = 0; c < output.length; c++) {
        let power = 0
        for (let i = 0; i < overlap; i += 4) power += output[c][start + i] ** 2
        if (power > level) {
          loudest = c
          level = power
        }
      }
      if (level > 1e-10) {
        const a = output[loudest]
        const b = input[loudest]
        for (const step of [4, 1]) {
          const range = step === 4 ? radius : 4
          const lo = Math.max(0, src - range)
          const hi = Math.min(limit, src + range)
          const stride = step === 4 ? 17 : 3
          let best = -Infinity
          for (let s = lo; s <= hi; s += step) {
            let dot = 0
            let energy = 0
            for (let i = 0; i < overlap; i += stride) {
              const x = a[start + i]
              const y = b[s + offsets[i]]
              dot += x * y
              energy += x * x + y * y
            }
            const score = (2 * dot) / (energy + 1e-12) - 0.025 * Math.abs(s - center) / radius
            if (score > best) {
              src = s
              best = score
            }
          }
        }
      }
    }
    for (let c = 0; c < input.length; c++) {
      const a = input[c]
      const b = output[c]
      for (let i = 0; i < count; i++) {
        const pos = src + offsets[i] - half + 1
        let sample = 0
        for (let k = Math.max(0, -pos); k < Math.min(taps, size - pos); k++) {
          sample += a[pos + k] * kernel[i * taps + k]
        }
        b[start + i] = start > 0 && i < hop
          ? b[start + i] * (1 - fade[i]) + sample * fade[i]
          : sample
      }
    }
    const percent = Math.floor((100 * (start + hop)) / size)
    if (percent > progress) report?.(Math.min(100, percent))
    progress = percent
  }
  return output
}
