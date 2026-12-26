// Небольшая самоорганизующаяся карта Кохонена (SOM). Обучается только на
// текущей записи. Четыре нейрона сопоставляют схожие фрагменты четырём сценам.
const FPS = 25
const UNITS = 4
type Features = [number, number, number, number]

export type ClipAnalysis = {
  energy: Float32Array
  pulse: Float32Array
  labels: Uint8Array
  novelty: Float32Array
}

export type ClipScene = {
  start: number
  end: number
  visual: number
}

function distance(a: Features, b: Features) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 + (a[3] - b[3]) ** 2
}

function winner(map: Features[], frame: Features) {
  let best = 0
  let error = distance(map[0], frame)
  for (let i = 1; i < map.length; i++) {
    const d = distance(map[i], frame)
    if (d < error) {
      best = i
      error = d
    }
  }
  return best
}

function trainMap(frames: Features[]) {
  // Начальные веса - реальные кадры с разными уровнями энергии.
  const sorted = frames.slice().sort((a, b) => a[0] - b[0])
  const map = Array.from({ length: UNITS }, (_, i) =>
    sorted[Math.floor((i + 0.5) * sorted.length / UNITS)].slice() as Features
  )
  // Воспроизводимая перестановка исключает привязку весов к концу трека.
  let seed = 43
  const order = frames.slice()
  for (let epoch = 0; epoch < 10; epoch++) {
    for (let i = order.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const j = seed % (i + 1)
      const temp = order[i]
      order[i] = order[j]
      order[j] = temp
    }
    const rate = 0.22 * 0.72 ** epoch
    const radius = 1.2 * 0.84 ** epoch
    const influence = map.map((_, d) => rate * Math.exp(-(d * d) / (2 * radius * radius)))
    for (const f of order) {
      const match = winner(map, f)
      for (let n = 0; n < UNITS; n++) {
        const gain = influence[Math.abs(match - n)]
        for (let k = 0; k < f.length; k++) map[n][k] += gain * (f[k] - map[n][k])
      }
    }
  }
  return map
}

export function analyseClip(buffer: Pick<AudioBuffer, "sampleRate" | "length" | "numberOfChannels" | "getChannelData">): ClipAnalysis {
  const size = Math.round(buffer.sampleRate / FPS)
  const count = Math.ceil(buffer.length / size)
  const energy = new Float32Array(count)
  const pulse = new Float32Array(count)
  const bass = new Float32Array(count)
  const treble = new Float32Array(count)
  const lowAlpha = 1 - Math.exp(-2 * Math.PI * 180 / buffer.sampleRate)
  const midAlpha = 1 - Math.exp(-2 * Math.PI * 3500 / buffer.sampleRate)

  // Считаем энергии по каналам отдельно, чтобы противофазный сигнал не исчез.
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel)
    let low = 0, mid = 0
    for (let i = 0; i < count; i++) {
      const start = i * size
      const end = Math.min(buffer.length, start + size)
      let total = 0, bottom = 0, top = 0
      for (let j = start; j < end; j++) {
        const value = Number.isFinite(samples[j]) ? Math.min(1, Math.max(-1, samples[j])) : 0
        low += (value - low) * lowAlpha
        mid += (value - mid) * midAlpha
        total += value * value
        bottom += low * low
        top += (value - mid) ** 2
      }
      const scale = 1 / ((end - start) * buffer.numberOfChannels)
      energy[i] += total * scale
      bass[i] += bottom * scale
      treble[i] += top * scale
    }
  }

  const peak = Math.max(1e-7, energy.slice().sort()[Math.floor(count * 0.99)])
  const frames: Features[] = []
  let envelope = 0
  for (let i = 0; i < count; i++) {
    const power = energy[i]
    const rms = Math.min(1, Math.sqrt(power / peak))
    const attack = Math.max(0, rms - envelope)
    envelope += (rms - envelope) * 0.32
    energy[i] = envelope
    pulse[i] = Math.min(1, Math.max((pulse[i - 1] || 0) * 0.72, attack * 2))
    const den = power + peak * 0.002
    frames.push([rms, Math.sqrt(bass[i] / den), Math.sqrt(treble[i] / den), attack])
  }
  const map = trainMap(frames)
  const labels = Uint8Array.from(frames, f => winner(map, f))
  const novelty = Float32Array.from(labels, (n, i) =>
    distance(map[n], map[labels[Math.max(i - 6, 0)]]) + frames[i][3]
  )
  return { energy, pulse, labels, novelty }
}

// Ограниченное окно вокруг опорного времени сохраняет размеренный ритм.
// Внутри окна монтажная точка выбирается по смене нейронов и атаке.
export function planClip(analysis: ClipAnalysis, start: number, length: number, pace: number): ClipScene[] {
  const shots = Math.max(1, Math.round(length / pace))
  const spacing = length / shots
  const scenes: ClipScene[] = []
  let cut = 0
  for (let i = 1; i <= shots; i++) {
    const from = cut
    cut = length
    if (i !== shots) {
      const center = (start + spacing * i) * FPS
      const margin = spacing * FPS * 0.19
      let best = -Infinity
      for (let j = Math.ceil(center - margin); j <= center + margin; j++) {
        const score = analysis.novelty[j] - 0.12 * Math.abs(j - center) / margin
        if (score > best) {
          cut = j / FPS - start
          best = score
        }
      }
    }
    const votes = Array<number>(UNITS).fill(0)
    for (let j = Math.floor((start + from) * FPS); j < (start + cut) * FPS && j < analysis.labels.length; j++) {
      votes[analysis.labels[j]] += 1 + analysis.pulse[j]
    }
    let visual = votes.indexOf(Math.max(...votes))
    if (visual === scenes[i - 2]?.visual) {
      votes[visual] = -1
      const alternative = votes.indexOf(Math.max(...votes))
      visual = votes[alternative] > 0 ? alternative : (visual + 1) % UNITS
    }
    scenes.push({ start: from, end: cut, visual })
  }
  return scenes
}

export function clipLevels(analysis: ClipAnalysis, seconds: number) {
  const i = Math.max(0, Math.min(analysis.energy.length - 1, Math.floor(seconds * FPS)))
  return { energy: analysis.energy[i], pulse: analysis.pulse[i] }
}
