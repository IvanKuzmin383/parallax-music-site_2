// Окна 400 мс с шагом 100 мс, абсолютный и относительный пороги.
type Samples = Pick<AudioBuffer, "getChannelData" | "numberOfChannels" | "length">

export function measureLoudness(buffer: Samples, rate: number) {
  // K-weighting coefficients for the two decoder rates.
  if (rate !== 44100 && rate !== 48000) throw new RangeError("Unsupported sample rate")
  const [b0, b1, b2, a1, a2, h1, h2] = rate === 48000
    ? [1.53512486, -2.69169619, 1.19839281, 1.69065929, -0.73248077, 1.99004745, -0.99007225]
    : [1.53084123, -2.65097999, 1.16907908, 1.66365511, -0.71259543, 1.98916967, -0.98919904]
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
      const y = b0 * x + b1 * x1 + b2 * x2 + a1 * y1 + a2 * y2
      const z = y - 2 * y1 + y2 + h1 * z1 + h2 * z2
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
  const short: (number | null)[] = []
  for (let i = 0; (i + 30) * step <= buffer.length; i += 10) {
    let power = 0
    for (let j = 0; j < 30; j++) power += powers[i + j]
    short.push(power ? -0.691 + 10 * Math.log10(power / (30 * step)) : null)
  }
  const active = short.filter((v): v is number => v !== null && v > -70)
  const threshold = 10 * Math.log10(mean(active.map(v => 10 ** (v / 10)))) - 20
  const sorted = active.filter(v => v >= threshold).sort((a, b) => a - b)
  const percentile = (q: number) => sorted[Math.round((sorted.length - 1) * q)]
  const range = sorted.length >= 2 ? percentile(.95) - percentile(.1) : null
  return { short, range, levels: {
    peakDb: peak > 0 ? 20 * Math.log10(peak) : null,
    lufs: buffer.numberOfChannels <= 2 && Number.isFinite(lufs) ? lufs : null,
    intro: first / rate,
    outro: (buffer.length - last - 1) / rate,
    silent: last < 0,
  } }
}
