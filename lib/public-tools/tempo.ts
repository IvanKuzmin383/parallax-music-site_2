export function validTempo(value: number) {
  return Number.isFinite(value) && value >= 20 && value <= 400
}

export function parseTempo(raw: string) {
  const value = Number(raw.trim().replace(",", "."))
  return /^\d{1,3}([.,]\d{1,3})?$/.test(raw.trim()) && validTempo(value) ? value : null
}

export function tempoFromTaps(taps: number[]) {
  if (taps.length < 2) return null
  const gaps = taps.slice(1).map((t, i) => t - taps[i]).sort((a, b) => a - b)
  const middle = gaps[Math.floor(gaps.length / 2)]
  const beats = gaps.filter((t) => Math.abs(t - middle) < middle * 0.3)
  const tempo = Math.round(600000 * beats.length / beats.reduce((a, b) => a + b, 0)) / 10
  return validTempo(tempo) ? tempo : null
}

export const subdivisions = [1, 2, 4, 8, 16, 32, 64]
export const rhythms = { "Прямая": 1, "С точкой": 1.5, "Триоль": 2 / 3 }

export function noteTime(bpm: number, denominator: number, factor = 1) {
  const ms = (240000 * factor) / (bpm * denominator)
  return { ms, hz: 1000 / ms }
}

export function reverbTimes(bpm: number, beats: number, preDivision: number) {
  const pre = noteTime(bpm, preDivision).ms
  const total = beats * 60000 / bpm
  return { pre, decay: total - pre, total }
}

// Compare attack patterns, not the waveform. An independent envelope for each
// channel prevents phase cancellation. The low band favours the kick over hats.
export function detectTempo(buffer: Pick<AudioBuffer, "sampleRate" | "getChannelData" | "numberOfChannels" | "length">, start: number, end: number) {
  const rate = buffer.sampleRate
  const step = Math.max(1, Math.round(rate / 200))
  const fps = rate / step
  const offset = Math.max(0, Math.round(start * rate))
  const count = Math.floor((Math.min(buffer.length, end * rate) - offset) / step)
  if (count < fps * 5) return null

  const envelope = new Float64Array(count)
  const alpha = 1 - Math.exp(-2 * Math.PI * 180 / rate)
  for (let ch = 0; ch < Math.min(2, buffer.numberOfChannels); ch++) {
    const data = buffer.getChannelData(ch)
    let low = 0, prev = 0, prevBass = 0
    for (let i = 0, k = offset; i < count; i++) {
      let sum = 0, bass = 0
      for (let j = 0; j < step; j++, k++) {
        const sample = data[k]
        low += alpha * (sample - low)
        sum += sample * sample
        bass += low * low
      }
      const volume = Math.sqrt(sum / step)
      const bottom = Math.sqrt(bass / step)
      envelope[i] += Math.max(0, volume - prev) + 2 * Math.max(0, bottom - prevBass)
      prev = Math.max(volume, prev * 0.92)
      prevBass = Math.max(bottom, prevBass * 0.92)
    }
  }

  let max = 0, mean = 0
  for (const energy of envelope) {
    max = Math.max(max, energy)
    mean += energy / count
  }
  if (max < 1e-5) return null
  // Smooth over 5 frames so small differences in attack timing are tolerated.
  const attacks = new Float64Array(count)
  let sum = 0
  for (let i = 2; i < count - 2; i++) {
    const energy = Math.sqrt(Math.max(0, envelope[i] - mean))
    for (let j = -2; j <= 2; j++) attacks[i + j] += energy * (3 - Math.abs(j))
    sum += 9 * energy
  }
  for (let i = 0; i < count; i++) attacks[i] -= sum / count
  const minLag = Math.ceil(60 * fps / 220)
  const maxLag = Math.floor(60 * fps / 55)
  const scores = new Float64Array(maxLag * 3 + 13)
  for (let lag = minLag - 10; lag < scores.length; lag++) {
    let a = 0, b = 0, product = 0
    for (let i = lag; i < count; i++) {
      a += attacks[i] ** 2
      b += attacks[i - lag] ** 2
      product += attacks[i] * attacks[i - lag]
    }
    scores[lag] = product / (Math.sqrt(a * b) || 1)
  }

  // A beat can fall between two analysis windows. Sum nearby correlations
  // before choosing a peak so a split peak is not mistaken for half tempo.
  const support = new Float64Array(scores.length)
  for (let i = minLag - 1; i <= 3 * maxLag + 1; i++) {
    for (let d = -6; d <= 6; d++) support[i] += scores[i + d] * (7 - Math.abs(d)) / 49
  }
  let best = 0, period = 0
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (support[lag] < support[lag - 1] || support[lag] < support[lag + 1]) continue
    const score = 0.55 * support[lag] + 0.3 * support[2 * lag] + 0.15 * support[3 * lag]
    // Prefer the first peak if a multiple is almost equally strong.
    if (score > best * 1.08) {
      best = score
      period = lag
    }
  }
  if (best < 0.075 || !period) return null
  // Estimate the fractional lag from the centres of all three peaks.
  let total = 0, weight = 0
  for (let n = 1; n <= 3; n++) {
    for (let d = -8; d <= 8; d++) {
      const lag = period * n + d
      const w = Math.max(0, scores[lag]) * n
      total += w * lag / n
      weight += w
    }
  }
  const estimate = 60 * fps * weight / total
  if (!validTempo(estimate)) return null
  return {
    bpm: Math.abs(estimate - Math.round(estimate)) < 0.2 ? Math.round(estimate) : Math.round(estimate * 10) / 10,
    confidence: best > 0.34 ? "высокая" : best > 0.17 ? "средняя" : "низкая",
  }
}
