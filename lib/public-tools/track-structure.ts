import type { spectrum } from "./track-spectrum"

type Frames = ReturnType<typeof spectrum>["frames"]
export type Section = { start: number; end: number; name: string; repeat?: number }
function unit(v: number[]) {
  const scale = Math.hypot(...v) || 1
  return v.map(x => x / scale)
}
function similarity(a: number[], b: number[]) {
  let total = 0
  for (let i = 0; i < a.length; i++) total += a[i] * b[i]
  return total
}

export function structure(frames: Frames, levels: number[], duration: number) {
  const max = Math.max(...levels)
  const energy = levels.map(x => x < -65 ? 0 : Math.max(0, 1 + (x - max) / 30))
  const features = frames.map(({ tones, energy: bands }, i) => unit([
    ...unit(tones), ...unit(bands.map(Math.sqrt)), energy[i],
  ]))
  // Match ordered six-second phrases, excluding neighbours and constant signals.
  const repeats: (number | null)[] = frames.map(() => null)
  const strength = frames.map(() => 0)
  const changes = frames.map((_, i) => i ? 1 - similarity(features[i], features[i - 1]) : 0)
  const phrase = 6
  for (let i = 0; i + phrase <= duration; i++) {
    if (energy[i] < .15 || Math.max(...changes.slice(i + 1, i + phrase)) < .045) continue
    for (let j = i + phrase + 1; j + phrase <= duration; j++) {
      if (energy[j] < .15) continue
      let score = 0
      for (let k = 0; k < phrase; k++) {
        score += similarity(features[i + k], features[j + k]) - .2 * Math.abs(energy[i + k] - energy[j + k])
      }
      score /= phrase
      if (score < .94) continue
      if (score > strength[i]) { strength[i] = score; repeats[i] = j }
      if (score > strength[j]) { strength[j] = score; repeats[j] = i }
    }
  }

  const boundaries: number[] = []
  const candidates = changes.map((difference, i) => ({
    i, score: difference + (i ? Math.abs(energy[i] - energy[i - 1]) : 0) +
      (strength[i] && !strength[i - 1] ? .28 : 0),
  })).filter(({ i, score }) => score > .22 && i >= 4 && i <= duration - 4)
  for (const { i } of candidates.sort((a, b) => b.score - a.score)) {
    if (boundaries.every(x => Math.abs(x - i) >= 6)) boundaries.push(i)
    if (boundaries.length >= Math.max(2, Math.ceil(duration / 14))) break
  }
  const starts = [0, ...boundaries.sort((a, b) => a - b)]
  const sections: Section[] = starts.map((start, i) => {
    const end = starts[i + 1] ?? duration
    const values = energy.slice(start, Math.ceil(end))
    const mean = values.reduce((a, b) => a + b, 0) / values.length
    const repeat = repeats.slice(start, Math.min(start + 4, end)).find(v => v !== null)
    let name = "Часть " + (i + 1)
    if (mean < .08) name = "Пауза"
    else if (repeat != null) name = mean > .75 ? "Возможный припев" : "Повтор темы"
    else if (starts.length === 1) name = "Вся запись"
    else if (!i && mean < .7) name = "Вступление"
    else if (end === duration && mean < .7) name = "Финал"
    else if (mean > .82) name = "Подъём"
    else if (mean < .6) name = "Тихая часть"
    return { start, end, name, repeat }
  })
  return { sections, energy, strength }
}

export function suggestions(data: ReturnType<typeof structure>, duration: number, seconds: number) {
  const { energy, sections, strength } = data
  const candidates = []
  for (let start = 0; start + seconds <= duration; start++) {
    const part = energy.slice(start, start + seconds)
    const average = part.reduce((a, b) => a + b, 0) / part.length
    if (average < .15) continue
    const repeated = strength.slice(start, start + seconds - 5).filter(Boolean).length >= 2
    const contrast = Math.max(...part) - Math.min(...part)
    const boundary = sections.some(s => s.start === start)
    const score = average + .15 * contrast + (repeated ? .15 : 0) + (boundary ? .09 : 0) + .1 * part[0]
    const reason = repeated ? "Повтор темы" : contrast > .35 ? "Перепад энергии" : "Устойчивое звучание"
    candidates.push({ start, score, reason })
  }
  const best: typeof candidates = []
  for (const item of candidates.sort((a, b) => b.score - a.score)) {
    if (best.every(other => Math.abs(other.start - item.start) >= seconds)) best.push(item)
    if (best.length === 3) break
  }
  return best
}
