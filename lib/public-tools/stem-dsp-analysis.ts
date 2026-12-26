export const roleNames = {
  drums: "Ударные", bass: "Бас", vocals: "Основной вокал", backing: "Бэк-вокал", guitar: "Гитара",
  keys: "Клавиши", synth: "Синтезатор", strings: "Струнные", brass: "Духовые", percussion: "Перкуссия",
  fx: "Эффекты", music: "Инструментал", other: "Другое",
}

export type Role = keyof typeof roleNames
type Bands = { low: number; mid: number; high: number }
export type StemStats = Bands & { peak: number; rms: number }
export type StemParams = Bands & { gain: number; pan: number; reverb: number; drive: number; width: number }
export type MasterParams = Bands & { gain: number; ceiling: number }
export type Stem = {
  id: string
  name: string
  audio: AudioBuffer
  role: Role
  mute: boolean
  solo: boolean
  params: StemParams
  stats: StemStats
}

const patterns: [Role, RegExp][] = [
  ["music", /^(?:instrumentals?|accompaniment|karaoke|минус|минусовк[аи]|инструментал|подложка)$/],
  ["backing", /^(?:back(?:ing|ground)(?:vocals?|vox)?|bgvs?|bvox|choirs?|harmon(?:y|ies)|adlibs?|б[еэ]к.*|подпев.*|хор)$/],
  ["drums", /^(?:drums?(?:kit)?|beats?|kicks?|snares?|toms?|hats?|hihats?|барабан.*|ударн.*|бочка|хэт.*|ритм)$/],
  ["bass", /^(?:bass(?:es|line|guitar|synth)?|subbass|808|бас(?:овая|гитара|ы|с)?)$/],
  ["vocals", /^(?:vocals?|singer|vox|voices?|acap+ell?a|leadvox|голос.*|вокал.*|акапел.*)$/],
  ["guitar", /^(?:guitars?|gtr|гитар.*)$/],
  ["percussion", /^(?:percs?|percussions?|shakers?|tambourine|шейкер.*|перкус.*|бубен)$/],
  ["keys", /^(?:keys?|keyboards?|rhodes|pianos?|organ|пиан.*|рояль|фортепиано|клавиш.*|орган)$/],
  ["strings", /^(?:strings?|violins?|violas?|cello|струн.*|скрип.*|виолончел.*)$/],
  ["brass", /^(?:winds?|brass|sax(?:ophone)?|horns?|flutes?|trumpet|духов.*|сакс.*|флейт.*|труб[аы])$/],
  ["synth", /^(?:synth(?:s|esizers?)?|pads?|arps?|синт.*|пэд.*)$/],
  ["fx", /^(?:s?fx|effects?|noise|ambience|riser|эффект.*|шум.*)$/],
  ["music", /^(?:music|instruments?|аккомпанемент|музыка)$/],
  ["other", /^(?:other|others|misc|другое|прочее)$/],
]

// Название песни может содержать имя другого инструмента. Учитываем суффикс файла в первую очередь.
function guessRole(filename: string): Role {
  const tokens = filename.toLowerCase().replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "")
    .replace(/no[\s_-]+vocals?|без[\s_-]+вокала/g, " instrumental ")
    .replace(/(?:back(?:ing|ground)?|б[еэ]к)[\s_-]+(?:vocals?|вокал|vox)/g, " backing ")
    .replace(/bass[\s_-]+drums?/g, " drums ")
    .replace(/(?:bass|бас(?:овая)?)[\s_-]+(?:guitars?|гитар[аы])/g, " bass ")
    .split(/[^\p{L}\d]+/u)
  for (const token of tokens.reverse()) {
    const found = patterns.find(([, pattern]) => pattern.test(token))
    if (found) return found[0]
  }
  return "other"
}

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x))
const rounded = (x: number) => Math.round(x * 10) / 10
export const amplitude = (db: number) => 10 ** (db / 20)
const db = (ratio: number) => 20 * Math.log10(Math.max(1e-8, ratio))
const neutral = { low: 0, mid: 0, high: 0 }

// RMS по каждому каналу отдельно. Противофазные сигналы не должны исчезать при измерении.
// Два однополюсных фильтра разделяют сигнал на 3 приблизительные полосы без хранения копии.
function inspect(buffer: AudioBuffer): StemStats {
  const { numberOfChannels, length, sampleRate } = buffer
  if (length === 0 || numberOfChannels < 1 || numberOfChannels > 2 || !sampleRate) {
    throw new Error("Нужна непустая моно- или стереодорожка.")
  }
  const bass = 1 - Math.exp(-2 * Math.PI * 180 / sampleRate)
  const presence = 1 - Math.exp(-2 * Math.PI * 3500 / sampleRate)
  let peak = 0, energy = 0, low = 0, mid = 0, high = 0
  for (let c = 0; c < numberOfChannels; c++) {
    const data = buffer.getChannelData(c)
    let bottom = 0, body = 0
    for (let i = 0; i < length; i++) {
      const sample = data[i]
      peak = Math.max(peak, Math.abs(sample))
      energy += sample * sample
      bottom += (sample - bottom) * bass
      body += (sample - body) * presence
      low += bottom * bottom
      mid += (body - bottom) ** 2
      high += (sample - body) ** 2
    }
  }
  if (!Number.isFinite(energy)) throw new Error("В дорожке есть некорректные отсчёты.")
  const rms = (power: number) => Math.min(1, Math.sqrt(power / (length * numberOfChannels)))
  return { peak: Math.min(1, peak), rms: rms(energy), low: rms(low), mid: rms(mid), high: rms(high) }
}

// Базовая громкость в dB RMS, посыл в комнату, насыщение и стереоширина в процентах.
const startingPoints: Record<Role, [number, number, number, number]> = {
  drums: [-21, 3, 10, 98], bass: [-22, 0, 12, 55], vocals: [-20, 11, 3, 100],
  backing: [-26, 19, 0, 116], guitar: [-24, 8, 6, 105], keys: [-24, 10, 2, 108],
  synth: [-24, 6, 2, 108], strings: [-25, 16, 0, 110], brass: [-25, 12, 2, 100],
  percussion: [-27, 8, 6, 110], fx: [-29, 7, 0, 110], music: [-18, 0, 0, 100],
  other: [-24, 0, 0, 100],
}

export function recommendStem(role: Role, stats: StemStats): StemParams {
  const { low, high, rms, peak } = stats
  if (peak < .0001 || rms < .00001) {
    return { ...neutral, gain: 0, pan: 0, reverb: 0, drive: 0, width: 100 }
  }
  const [target, reverb, drive, width] = startingPoints[role]
  const lead = role === "vocals"
  const keepBass = role === "bass" || role === "drums"
  const gain = Math.min(target - db(rms), -5 - db(peak))
  return {
    gain: rounded(clamp(gain, -24, 9)), pan: 0, reverb, drive, width,
    low: !keepBass && low > .52 * rms ? -2.4 : lead || role === "backing" ? -1.2 : 0,
    mid: lead ? 1.1 : role === "backing" || role === "guitar" ? -.8 : 0,
    high: high > .45 * rms ? -1.6 : lead && high < .16 * rms ? 1.3 : 0,
  }
}

export function makeStem(id: string, name: string, audio: AudioBuffer): Stem {
  const stats = inspect(audio)
  const role = guessRole(name)
  return { id, name, audio, role, stats, mute: false, solo: false, params: recommendStem(role, stats) }
}

export function activeStems(tracks: Stem[]) {
  const solo = tracks.some((track) => track.solo)
  return tracks.filter((track) => !track.mute && (!solo || track.solo))
}

export const roomSeconds = 1.4
export function mixDuration(tracks: Stem[]) {
  const dryEnd = tracks.reduce((end, t) => Math.max(end, t.audio.duration), 0)
  return activeStems(tracks).reduce((end, t) => t.params.reverb > 0
    ? Math.max(end, t.audio.duration + roomSeconds) : end, dryEnd)
}

// Оценка мощности для старта мастера и сравнения A/B. Не учитывает взаимную фазу и динамику.
export function estimateMix(active: Stem[]) {
  let dryPower = 0, wetPower = 0, peaks = 0, bass = 0, air = 0
  for (const { stats, params } of active) {
    const gain = amplitude(params.gain)
    const power = (stats.rms * gain) ** 2
    dryPower += stats.rms ** 2
    wetPower += power
    peaks += (stats.peak * gain) ** 2
    bass += (stats.low * gain) ** 2
    air += (stats.high * gain) ** 2
  }
  return { dry: Math.sqrt(dryPower), wet: Math.sqrt(wetPower), peaks: Math.sqrt(peaks), bass, air }
}

export function recommendMaster(tracks: Stem[]): MasterParams {
  const { wet, peaks, bass, air } = estimateMix(activeStems(tracks))
  const ceiling = -1
  if (wet < .00001) return { ...neutral, gain: 0, ceiling }
  const gain = Math.min(-15 - db(wet), -1.5 - db(peaks))
  return {
    ceiling, gain: rounded(clamp(gain, -18, 8)),
    low: bass > .45 * wet ** 2 ? -1.2 : 0, mid: 0,
    high: air > .18 * wet ** 2 ? -1 : air < .012 * wet ** 2 ? .6 : 0,
  }
}
