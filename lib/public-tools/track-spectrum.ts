export const bands = ["20-60", "60-120", "120-250", "250-500", "500-2k", "2-5k", "5-10k", "10-20k"]
const edges = [60, 120, 250, 500, 2000, 5000, 10000, 20000]
const size = 8192
const cos = Float64Array.from({ length: size }, (_, i) => Math.cos(2 * Math.PI * i / size))
const sin = Float64Array.from(cos, (_, i) => -Math.sin(2 * Math.PI * i / size))
const reversed = Uint16Array.from(cos, (_, i) => {
  let index = 0
  for (let n = size; n > 1; n >>= 1, i >>= 1) index = index * 2 + (i & 1)
  return index
})

// Pack two real channels into one complex transform. Hann windows overlap by 50%.
function transform(x: Float64Array, y: Float64Array) {
  for (let half = 1; half < size; half *= 2) {
    for (let base = 0; base < size; base += 2 * half) {
      for (let a = base, k = 0; a < base + half; a++, k += size / (2 * half)) {
        const b = a + half
        const re = x[b] * cos[k] - y[b] * sin[k]
        const im = x[b] * sin[k] + y[b] * cos[k]
        x[b] = x[a] - re
        y[b] = y[a] - im
        x[a] += re
        y[a] += im
      }
    }
  }
}

const profiles = [
  [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
]

function keyEstimate(chroma: number[]) {
  const peak = Math.max(...chroma)
  if (chroma.filter(v => v > peak * .1).length < 3) return null
  const notes = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"]
  const scores = profiles.flatMap((profile, mode) => notes.map((name, tonic) => {
    const avg = (v: number[]) => v.reduce((sum, n) => sum + n, 0) / v.length
    const a = avg(chroma), b = avg(profile)
    let xy = 0, xx = 0, yy = 0
    for (let i = 0; i < 12; i++) {
      const x = chroma[(i + tonic) % 12] - a, y = profile[i] - b
      xy += x * y
      xx += x * x
      yy += y * y
    }
    return { name: name + (mode ? " минор" : " мажор"), score: xy / (Math.sqrt(xx * yy) || 1) }
  })).sort((a, b) => b.score - a.score)
  if (scores[0].score < .45) return null
  return { name: scores[0].name, alternative: scores[0].score - scores[1].score < .1 ? scores[1].name : null }
}

export function spectrum(channels: Float32Array[], rate: number, progress: (n: number) => void) {
  const [left, right] = channels
  const x = new Float64Array(size), y = new Float64Array(size)
  const power = new Float64Array(size / 2)
  const bucket = Int8Array.from(power, (_, i) => {
    const hz = i * rate / size
    return hz < 20 ? -1 : edges.findIndex(edge => hz < edge)
  })
  const total = bands.map(() => 0), side = bands.map(() => 0)
  const high = new Float64Array(20)
  const chroma = Array<number>(12).fill(0)
  const frames = Array.from({ length: Math.ceil(left.length / rate) }, () => ({
    tones: chroma.slice(), energy: total.slice(), bassSide: 0,
  }))
  for (let start = 0; start < left.length; start += size / 2) {
    if (start % (size * 64) === 0) progress(Math.floor(100 * start / left.length))
    const frame = frames[Math.floor(start / rate)]
    for (let i = 0; i < size; i++) {
      const j = start + i - size / 2
      const w = .5 - .5 * cos[i]
      x[reversed[i]] = (left[j] || 0) * w
      y[reversed[i]] = (right?.[j] || 0) * w
    }
    transform(x, y)
    for (let k = 1; k < size / 2; k++) {
      const j = size - k
      const lr = x[k] + x[j], li = y[k] - y[j]
      const rr = y[k] + y[j], ri = x[j] - x[k]
      const e = power[k] = lr * lr + li * li + rr * rr + ri * ri
      const b = bucket[k]
      if (b < 0) continue
      total[b] += e
      if (b === 7) high[Math.floor((k * rate / size - 10000) / 500)] += e
      frame.energy[b] += e
      if (right) {
        const s = ((lr - rr) ** 2 + (li - ri) ** 2) / 2
        side[b] += s
        if (b < 2) frame.bassSide += s
      }
    }
    // Interpolate spectral peaks before folding them into pitch classes.
    for (let k = Math.ceil(60 * size / rate); k < 1600 * size / rate; k++) {
      if (power[k] <= power[k - 1] || power[k] <= power[k + 1]) continue
      const a = Math.log(power[k - 1] + 1e-20), b = Math.log(power[k] + 1e-20), c = Math.log(power[k + 1] + 1e-20)
      const freq = (k + .5 * (a - c) / (a - 2 * b + c || 1)) * rate / size
      const note = Math.round(69 + 12 * Math.log2(freq / 440)) % 12
      const weight = Math.sqrt(power[k])
      frame.tones[note] += weight
      chroma[note] += weight
    }
  }
  const sum = total.reduce((s, v) => s + v, 0)
  // Look for a persistent steep high-frequency roll-off. This cannot identify a codec.
  let cutoff: number | null = null
  for (let i = 4; i < high.length - 1; i++) {
    if (high[i - 1] > sum * 1e-6 && high[i - 2] > sum * 1e-6 &&
        Math.max(...high.slice(i)) < high[i - 1] * .001) {
      cutoff = 10000 + 500 * i
      break
    }
  }
  return {
    key: keyEstimate(chroma), frames, cutoff,
    distribution: total.map(e => sum ? e / sum * 100 : 0),
    bandWidth: total.map((e, i) => right && e > sum * .00001 ? side[i] / e * 100 : null),
  }
}
