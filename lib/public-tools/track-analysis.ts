import { measureLoudness } from "./loudness"
import { detectTempo } from "./tempo"
import { spectrum } from "./track-spectrum"
import { structure } from "./track-structure"

export type Finding = { start: number; end: number; title: string; advice: string }
const db = (energy: number) => energy > 0 ? 10 * Math.log10(energy) : null

// Fourfold interpolation using three fractional phases of a windowed sinc.
const kernels = [.25, .5, .75].map(phase => {
  const values = Array.from({ length: 16 }, (_, i) => {
    const t = Math.PI * (i - 7 - phase)
    return Math.sin(t) / t * (.5 + .5 * Math.cos(t / 8))
  })
  const norm = values.reduce((a, b) => a + b, 0)
  return values.map(v => v / norm)
})

function truePeak(samples: Float32Array, peak: number) {
  let index = 0
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= peak) { peak = Math.abs(samples[i]); index = i }
    // Outside the signal the source is zero padded.
    for (const kernel of kernels) {
      let value = 0
      if (i >= 7 && i + 8 < samples.length) {
        for (let k = 0; k < 16; k++) value += samples[i + k - 7] * kernel[k]
      } else {
        for (let k = 0; k < 16; k++) value += (samples[i + k - 7] || 0) * kernel[k]
      }
      if (Math.abs(value) > peak) { peak = Math.abs(value); index = i }
    }
  }
  return { peak, index }
}

export function analyze(channels: Float32Array<ArrayBuffer>[], rate: number, progress: (percent: number) => void = () => {}) {
  const [left, right] = channels
  const length = left.length, duration = length / rate
  const audio = { length, sampleRate: rate, numberOfChannels: channels.length, getChannelData: (i: number) => channels[i] }
  const { levels, short, range } = measureLoudness(audio, rate)
  progress(10)
  const wave = new Float32Array(540)
  const findings: Finding[] = []
  const issue = (start: number, end: number, title: string, advice: string) => {
    findings.push({ start: Math.max(0, start), end: Math.min(duration, end), title, advice })
  }
  const seconds: { rms: number; correlation: number | null }[] = []
  let l = 0, r = 0, cross = 0, sumL = 0, sumR = 0, clips = 0, clippedAt = -1, click = -1
  let runL = 0, runR = 0
  for (let start = 0; start < length; start += rate) {
    const end = Math.min(start + rate, length)
    let ll = 0, rr = 0, lr = 0
    for (let i = start; i < end; i++) {
      const a = left[i], b = right?.[i] ?? 0
      if (!Number.isFinite(a + b)) throw new Error("Invalid PCM")
      ll += a * a
      rr += b * b
      lr += a * b
      sumL += a
      sumR += b
      runL = Math.abs(a) >= .9999 ? runL + 1 : 0
      runR = Math.abs(b) >= .9999 ? runR + 1 : 0
      if (runL === 3 || runR === 3) {
        clips++
        if (clippedAt < 0) clippedAt = (i - 2) / rate
      }
      const j = Math.floor(i * wave.length / length)
      wave[j] = Math.max(wave[j], Math.abs(a), Math.abs(b))
      if (click < 0 && i && i + 1 < length &&
          (Math.abs(a - left[i - 1]) > .7 && Math.abs(a - left[i + 1]) > .7 ||
           right && Math.abs(b - right[i - 1]) > .7 && Math.abs(b - right[i + 1]) > .7)) click = i / rate
    }
    l += ll
    r += rr
    cross += lr
    seconds.push({ rms: db((ll + rr) / channels.length / (end - start)) ?? -160,
      correlation: ll && rr ? lr / Math.sqrt(ll * rr) : null })
  }
  const rms = db((l + r) / channels.length / length)
  const dc = Math.max(Math.abs(sumL), Math.abs(sumR)) / length
  const correlation = l && r ? cross / Math.sqrt(l * r) : null
  const width = right && l + r ? 50 * (1 - 2 * cross / (l + r)) : null
  const gainL = db(l / length), gainR = db(r / length)
  const crest = levels.peakDb !== null && rms !== null ? levels.peakDb - rms : null
  progress(18)
  let peak = 0, peakTime = 0
  for (const ch of channels) {
    const tp = truePeak(ch, peak)
    if (tp.peak > peak) { peak = tp.peak; peakTime = tp.index / rate }
  }
  const trueDb = db(peak * peak)
  progress(45)
  const { frames, ...spectral } = spectrum(channels, rate, p => progress(45 + Math.floor(p * .45)))
  const shape = structure(frames, seconds.map(s => s.rms), duration)
  const quiet = seconds.slice(0, Math.floor(duration)).map(s => s.rms).filter(n => n > -130 && n < -50)
    .sort((a, b) => a - b)
  const pauseLevel = quiet.length >= 2 ? quiet[Math.floor(quiet.length / 2)] : null
  progress(93)
  const tempo = levels.silent ? null : detectTempo(audio, levels.intro, duration - levels.outro)
  if (levels.silent) {
    issue(0, duration, "Очень тихая запись", "Пик ниже -60 дБFS. Проверьте экспорт и уровень сигнала.")
  } else {
    if (clips) issue(clippedAt - .5, clippedAt + 1, "Возможный клиппинг", "Есть серии отсчётов у предела. Проверьте исходный микс до лимитера.")
    if (trueDb !== null && trueDb > 0) issue(peakTime - .5, peakTime + 1, "Межсэмпловый пик выше 0 дБTP", "Проверьте запас на выходе лимитера перед сжатием в MP3 или AAC.")
    if (click >= 0) issue(click - .3, click + .5, "Резкий скачок", "Послушайте стык в наушниках. Это может быть щелчок или намеренная атака.")
    if (dc > .01) issue(0, duration, "Смещение нуля", "Проверьте постоянную составляющую на каналах до мастеринга.")
    if (spectral.cutoff) issue(0, duration, "Резкий спад выше " + spectral.cutoff / 1000 + " кГц",
      "Так бывает после сжатия или фильтрации. Сравните с исходником проекта. По спектру нельзя достоверно определить конвертацию из MP3.")
    if (right && (gainL === null || gainR === null || Math.abs(gainL - gainR) > 4))
      issue(0, duration, "Разница уровней каналов", "Проверьте панораму, кабели и экспорт обоих каналов.")
    if (crest !== null && crest < 5 && duration >= 5)
      issue(0, duration, "Небольшой запас между RMS и пиком", "Сравните с версией до лимитера. Сохранилась ли атака ударных?")
    if (levels.intro >= 1) issue(0, levels.intro + .5, "Пауза в начале", "Проверьте, нужна ли пауза перед вступлением.")
    if (levels.outro >= 2) issue(duration - levels.outro - .5, duration, "Пауза в конце", "Проверьте длину хвоста после затухания.")
    if (Math.max(...channels.map(c => Math.max(Math.abs(c[0]), Math.abs(c[length - 1])))) > .1) {
      const first = channels.some(c => Math.abs(c[0]) > .1)
      issue(first ? 0 : duration - 1, first ? 1 : duration, "Резкая граница файла", "Проверьте край записи. Если есть щелчок, добавьте короткое затухание.")
    }
    const regions = (flags: boolean[], title: string, advice: string) => {
      for (let i = 0, count = 0; i < flags.length && count < 3; i++) {
        if (!flags[i]) continue
        const start = i
        while (flags[i + 1]) i++
        issue(start, i + 1, title, advice)
        count++
      }
    }
    regions(seconds.map(s => s.rms > -55 && s.correlation !== null && s.correlation < -.2),
      "Отрицательная корреляция", "Переключите плеер в моно и проверьте, какие элементы теряются.")
    regions(frames.map(({ energy, bassSide }, i) => {
      const bass = energy[0] + energy[1]
      return seconds[i].rms > -55 && bass > energy.reduce((a,b) => a+b, 0) * .05 && bassSide > .65 * bass
    }), "Бас слабеет в моно", "Сравните оригинал и моно. Проверьте фазу и расширители ниже 120 Гц.")
    regions(seconds.map((s, i) => i > levels.intro && i + 1 < duration - levels.outro && s.rms < -65),
      "Пауза внутри трека", "Послушайте переход и проверьте, запланирована ли тишина.")
  }
  return {
    ...levels, ...spectral, key: levels.silent ? null : spectral.key, short, range, tempo, shape, wave, duration, rms, dc, gainL, gainR,
    crest, width, correlation, clips, trueDb, findings, peakTime, pauseLevel, mono: !right,
  }
}

export type Analysis = ReturnType<typeof analyze>
