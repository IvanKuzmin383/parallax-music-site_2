import { applyLookaheadPeakLimiter, createStereoWidener, linearCurve, softClipCurve } from "../tools-mastering-dsp"
import { activeStems, amplitude, estimateMix, roomSeconds, type MasterParams, type Stem, type StemParams } from "./stem-dsp-analysis"

export { activeStems, makeStem, mixDuration, recommendMaster, recommendStem, roleNames } from "./stem-dsp-analysis"
export type { MasterParams, Role, Stem, StemParams, StemStats } from "./stem-dsp-analysis"

export type LiveMix = {
  stop(): void
  update(tracks: Stem[], master: MasterParams, processed: boolean, levelMatch: boolean): void
  analyser: AnalyserNode
  reduction(): number
}

const rate = 44100
const shape = softClipCurve(1.8)
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

// При старте устанавливаем параметры до первого отсчёта, дальнейшие изменения сглаживаем.
type SetValue = (param: AudioParam, value: number) => void
function level(ctx: BaseAudioContext, value = 1) {
  const node = ctx.createGain()
  node.gain.value = value
  return node
}

function equalizer(ctx: BaseAudioContext, input: AudioNode, master = false) {
  const low = ctx.createBiquadFilter(), mid = ctx.createBiquadFilter(), high = ctx.createBiquadFilter()
  low.type = "lowshelf"
  low.frequency.value = master ? 100 : 160
  mid.type = "peaking"
  mid.frequency.value = master ? 2000 : 1200
  mid.Q.value = .8
  high.type = "highshelf"
  high.frequency.value = master ? 8000 : 6400
  input.connect(low).connect(mid).connect(high)
  return {
    output: high,
    adjust(set: SetValue, p: Pick<StemParams, "low" | "mid" | "high">) {
      set(low.gain, clamp(p.low, -12, 12))
      set(mid.gain, clamp(p.mid, -12, 12))
      set(high.gain, clamp(p.high, -12, 12))
    },
  }
}

// Одинаковая стереокомната для всего микса. Фиксированный импульс сохраняет фазу при
// отдельном экспорте дорожек, чтобы их сумма в DAW воспроизводила общий посыл.
function room(ctx: BaseAudioContext, destination: AudioNode) {
  const impulse = ctx.createBuffer(2, Math.round(roomSeconds * ctx.sampleRate), ctx.sampleRate)
  const start = Math.round(.017 * ctx.sampleRate)
  let seed = 19371
  for (let c = 0; c < 2; c++) {
    const data = impulse.getChannelData(c)
    let energy = 0, filtered = 0
    for (let i = start; i < data.length; i++) {
      seed = Math.imul(seed, 1664525) + 1013904223 | 0
      filtered = .56 * filtered + .44 * (seed / 2147483648)
      data[i] = filtered * (1 - i / data.length) ** 4
      energy += data[i] ** 2
    }
    const scale = .7 / Math.sqrt(energy)
    for (let i = start; i < data.length; i++) data[i] *= scale
  }
  const convolver = ctx.createConvolver()
  convolver.normalize = false
  convolver.buffer = impulse
  convolver.connect(destination)
  return convolver
}

function channel(ctx: BaseAudioContext, stem: Stem, sum: AudioNode, space?: AudioNode, original?: AudioNode) {
  const source = ctx.createBufferSource()
  source.buffer = stem.audio
  const gate = level(ctx)
  source.connect(gate)
  if (original) gate.connect(original)
  const eq = equalizer(ctx, gate)

  const clean = level(ctx), colour = level(ctx)
  const saturation = ctx.createWaveShaper()
  saturation.curve = shape
  const fader = level(ctx)
  const mono = stem.audio.numberOfChannels === 1
  eq.output.connect(clean).connect(fader)
  eq.output.connect(saturation).connect(colour).connect(fader)

  const width = mono ? null : createStereoWidener(ctx)
  if (width) fader.connect(width.input)
  const pan = ctx.createStereoPanner()
  const image = width?.output ?? fader
  image.connect(pan).connect(sum)
  const send = level(ctx)
  if (space) pan.connect(send).connect(space)

  return {
    source,
    adjust(set: SetValue, params: StemParams, active: boolean) {
      set(gate.gain, active ? 1 : 0)
      eq.adjust(set, params)
      const drive = clamp(params.drive / 100, 0, 1)
      set(clean.gain, 1 - drive)
      set(colour.gain, drive)
      // StereoPanner ослабляет каждый канал моноисточника на 3 дБ по центру.
      set(fader.gain, amplitude(clamp(params.gain, -48, 12)) * (mono ? Math.SQRT2 : 1))
      width?.setWidth(clamp(params.width / 100, 0, 1.8))
      set(pan.pan, clamp(params.pan / 100, -1, 1))
      set(send.gain, clamp(params.reverb / 100, 0, 1))
    },
  }
}

function mixer(ctx: BaseAudioContext, tracks: Stem[], master: MasterParams | null, original?: AudioNode) {
  const sum = level(ctx)
  const space = original || tracks.some((track) => track.params.reverb > 0) ? room(ctx, sum) : undefined
  const channels = new Map(tracks.map((t) => [t.id, channel(ctx, t, sum, space, original)]))
  const eq = master ? equalizer(ctx, sum, true) : null
  const output = level(ctx)
  const processed = eq?.output ?? sum
  processed.connect(output)

  const values = new Map<AudioParam, number>()
  let running = false
  const set: SetValue = (param, value) => {
    if (values.get(param) === value) return
    if (running) param.setTargetAtTime(value, ctx.currentTime, .008)
    else param.value = value
    values.set(param, value)
  }
  return {
    output, set,
    adjust(list: Stem[], settings: MasterParams | null) {
      const audible = activeStems(list)
      const ids = new Set(audible.map((track) => track.id))
      for (const t of list) channels.get(t.id)?.adjust(set, t.params, ids.has(t.id))
      if (settings) {
        eq?.adjust(set, settings)
        set(output.gain, amplitude(clamp(settings.gain, -18, 18)))
      }
      return audible
    },
    start(offset: number) {
      const when = ctx.currentTime + (original ? .008 : 0)
      for (const { source } of channels.values()) {
        if (source.buffer && offset < source.buffer.duration) source.start(when, offset)
      }
      running = true
    },
    stop(when: number) {
      for (const { source } of channels.values()) {
        // При перемотке короткие каналы могли закончиться до точки старта.
        try { source.stop(when) } catch { /* Источник не запускался. */ }
      }
    },
  }
}

// Оценка по пикам до ограничителя. В начале воспроизведения нативный reduction
// может быть ниже нуля даже на тишине. Анализ каналов отдельно сохраняет противофазу.
function peakReduction(ctx: AudioContext, input: AudioNode) {
  const split = ctx.createChannelSplitter(2)
  input.connect(split)
  const probes = [ctx.createAnalyser(), ctx.createAnalyser()]
  probes.forEach((meter, index) => split.connect(meter, index))
  const samples = new Float32Array(probes[0].fftSize)
  return () => {
    let peak = 1
    for (const meter of probes) {
      meter.getFloatTimeDomainData(samples)
      for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]))
    }
    return peak > 1 ? -20 * Math.log10(peak) : 0
  }
}

export function playMix(
  ctx: AudioContext, tracks: Stem[], master: MasterParams, offset: number, processed: boolean, levelMatch: boolean,
): LiveMix {
  const dry = level(ctx), wet = level(ctx), direct = level(ctx)
  const graph = mixer(ctx, tracks, master, direct)
  // Сопоставляем обе ветви с задержкой упреждения нативного компрессора (6 мс).
  const delay = ctx.createDelay(.02)
  delay.delayTime.value = .006
  direct.connect(delay).connect(dry)

  // Перенос порога на вход и выход исключает зависимость автокомпенсации от потолка.
  const input = level(ctx), ceiling = level(ctx)
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = 0
  limiter.knee.value = 0
  limiter.ratio.value = 20
  limiter.attack.value = .001
  limiter.release.value = .055
  const guard = ctx.createWaveShaper()
  guard.curve = linearCurve()
  graph.output.connect(input).connect(limiter).connect(guard).connect(ceiling).connect(wet)
  const reduction = peakReduction(ctx, input)

  const monitor = level(ctx)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 2048
  analyser.smoothingTimeConstant = .72
  dry.connect(monitor)
  wet.connect(monitor)
  monitor.connect(analyser).connect(ctx.destination)

  let stopped = false, listening = false
  function update(list: Stem[], settings: MasterParams, useProcessing: boolean, match: boolean) {
    if (stopped) return
    const active = graph.adjust(list, settings)
    const cap = amplitude(clamp(settings.ceiling, -12, -.1))
    graph.set(input.gain, 1 / cap)
    graph.set(ceiling.gain, cap)
    const { dry: before, wet: after } = estimateMix(active)
    const result = after * amplitude(settings.gain)
    // Выравнивание только при прослушивании. Ослабляем более громкую сторону сравнения.
    const target = Math.min(before, result, .2)
    const compare = (rms: number) => match && target > 0 ? target / rms : 1
    graph.set(dry.gain, useProcessing ? 0 : compare(before))
    graph.set(wet.gain, useProcessing ? compare(result) : 0)
    listening = useProcessing && active.length > 0
  }
  update(tracks, master, processed, levelMatch)
  graph.start(Math.max(0, offset))
  return {
    analyser, update,
    reduction: () => !stopped && listening ? reduction() : 0,
    stop() {
      if (stopped) return
      stopped = true
      const now = ctx.currentTime
      monitor.gain.setTargetAtTime(0, now, .003)
      graph.stop(now + .02)
      setTimeout(() => analyser.disconnect(), 32)
    },
  }
}

export async function renderMix(tracks: Stem[], master: MasterParams | null, duration: number): Promise<AudioBuffer> {
  const audible = activeStems(tracks)
  if (!audible.length) throw new Error("Включите дорожки для экспорта.")
  const frames = Math.round(duration * rate)
  if (!Number.isSafeInteger(frames) || frames < 1 || frames > 0x7fffffff) {
    throw new Error("Недопустимая длительность микса.")
  }
  const ctx = new OfflineAudioContext(2, frames, rate)
  const graph = mixer(ctx, audible, master)
  graph.output.connect(ctx.destination)
  graph.adjust(audible, master)
  graph.start(0)
  const audio = await ctx.startRendering()
  // На экспорте есть доступ к следующему отсчёту без задержки начала материала.
  // Сохраняем обработанные стемы без мастер-ограничителя и без потери запаса float.
  if (master) applyLookaheadPeakLimiter(audio, clamp(master.ceiling, -12, -.1), 6, 55)
  return audio
}
