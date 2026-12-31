import type { Analysis } from "./track-analysis"

export function time(seconds: number) {
  const s = Math.floor(seconds)
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0")
}

export const modes = ["Оригинал", "Моно", "Смартфон", "Ноутбук", "Колонка", "Автомобиль", "Узкая полоса", "Тихо", "Боковой канал"] as const
export type Mode = (typeof modes)[number]

export function matchLevels(a: Analysis, b?: Analysis) {
  if (!b || a.lufs === null || b.lufs === null || a.trueDb === null || b.trueDb === null) return null
  // Web Audio duplicates a mono source into both speakers.
  const first = a.lufs + (a.mono ? 10 * Math.log10(2) : 0)
  const second = b.lufs + (b.mono ? 10 * Math.log10(2) : 0)
  const target = Math.min(first, second, first - a.trueDb, second - b.trueDb)
  return [target - first, target - second]
}

// Only the monitor path is processed. Neither the measured PCM nor WAV export is modified.
function monitor(ctx: AudioContext, source: AudioNode, mode: Mode, db: number) {
  let last = source
  function filter(type: BiquadFilterType, frequency: number, gain = 0) {
    const node = ctx.createBiquadFilter()
    node.type = type
    node.frequency.value = frequency
    node.gain.value = gain
    node.Q.value = .707
    last.connect(node)
    last = node
  }
  if (mode === "Боковой канал") {
    const split = ctx.createChannelSplitter(2)
    const sum = ctx.createGain()
    last.connect(split)
    for (let i = 0; i < 2; i++) {
      const gain = ctx.createGain()
      gain.gain.value = i ? -.5 : .5
      split.connect(gain, i)
      gain.connect(sum)
    }
    last = sum
  } else if (mode === "Моно" || mode === "Смартфон" || mode === "Колонка") {
    const mono = ctx.createGain()
    mono.channelCountMode = "explicit"
    mono.channelCount = 1
    last.connect(mono)
    last = mono
  }
  switch (mode) {
    case "Смартфон": filter("highpass", 350); filter("lowpass", 7800); break
    case "Ноутбук": filter("highpass", 200); filter("lowpass", 12000); break
    case "Колонка": filter("highpass", 110); filter("lowpass", 13500); break
    case "Автомобиль": filter("lowshelf", 110, 4); filter("peaking", 450, -3); db -= 4; break
    case "Узкая полоса": filter("highpass", 300); filter("lowpass", 3400); break
    case "Тихо": db -= 20; break
  }
  const output = ctx.createGain()
  output.gain.value = 10 ** (db / 20)
  last.connect(output)
  output.connect(ctx.destination)
}

export class TrackPlayer {
  private ctx?: AudioContext
  private node?: AudioBufferSourceNode
  private origin = 0
  private timer = 0

  pause() {
    window.clearInterval(this.timer)
    if (this.node) {
      this.node.onended = null
      this.node.stop()
      this.node.disconnect()
      this.node = undefined
    }
  }

  close() {
    this.pause()
    void this.ctx?.close()
    this.ctx = undefined
  }

  play(audio: AudioBuffer, start: number, end: number, mode: Mode, db: number,
    update: (time: number, done: boolean) => void, fail: () => void) {
    this.pause()
    const ctx = this.ctx ??= new AudioContext()
    const node = this.node = ctx.createBufferSource()
    node.buffer = audio
    monitor(ctx, node, mode, db)
    this.origin = ctx.currentTime - start
    node.onended = () => {
      if (this.node !== node) return
      this.pause()
      update(end, true)
    }
    node.start(0, start, end - start)
    this.timer = window.setInterval(() => update(Math.min(end, ctx.currentTime - this.origin), false), 60)
    void ctx.resume().catch(() => { if (node === this.node) fail() })
  }
}
