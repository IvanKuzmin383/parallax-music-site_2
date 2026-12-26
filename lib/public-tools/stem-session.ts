import { makeStem, recommendMaster, recommendStem, type MasterParams, type Stem } from "./stem-engine"

export interface Mix {
  tracks: Stem[]
  master: MasterParams
}

export function prepareSession(tracks: Stem[], additions: Stem[]) {
  const issues: string[] = []
  const combined = [...tracks, ...additions]
  const full = (stem: Stem) => /(?:^|[\s._(-])(?:full[ _-]?(?:mix|song|track)|master(?:ed)?|полный[ _-]микс|мастер)(?:$|[\s._)-])/iu.test(stem.name)
  const hasParts = combined.some((stem) => !full(stem))
  const prepared = combined.map((stem) => {
    if (!hasParts || stem.mute || !full(stem)) return stem
    issues.push("«" + stem.name + "» похож на готовый микс. Звук этой дорожки выключен, чтобы партии не дублировались.")
    return { ...stem, mute: true, solo: false }
  })
  const times = prepared.map((stem) => stem.audio.duration)
  if (Math.max(...times) - Math.min(...times) > .25) {
    issues.push("Дорожки разной длины. Все начнутся с нулевой отметки. Проверьте, совпадают ли вступления.")
  }
  return { prepared, issues }
}

export function autoBalance(tracks: Stem[]): Mix {
  const adjusted = tracks.map((track) => ({ ...track, params: recommendStem(track.role, track.stats) }))
  return { tracks: adjusted, master: recommendMaster(adjusted) }
}

// History shares immutable AudioBuffers. Drop the whole history on project/track changes.
export type MixHistory = { current: Mix; undo: Mix[]; redo: Mix[]; group?: string; at?: number }
export type MixAction = { type: "replace"; mix: Mix } | { type: "undo" | "redo" }
  | { type: "change"; mix: Mix; group?: string; at: number }

export function mixerHistory(state: MixHistory, action: MixAction): MixHistory {
  switch (action.type) {
    case "replace": return { current: action.mix, undo: [], redo: [] }
    case "change": {
      const combine = action.group && action.group === state.group && action.at - (state.at ?? 0) < 650
      return { current: action.mix, undo: combine ? state.undo : [...state.undo.slice(-39), state.current],
        redo: [], group: action.group, at: action.at }
    }
    case "undo": return state.undo.length
      ? { current: state.undo[state.undo.length - 1], undo: state.undo.slice(0, -1), redo: [...state.redo, state.current] }
      : state
    case "redo": return state.redo.length
      ? { current: state.redo[state.redo.length - 1], undo: [...state.undo, state.current], redo: state.redo.slice(0, -1) }
      : state
  }
}

// Synthetic sound check: decaying test tones, noise transients and a stereo sweep.
// No media downloads, samples, external session or microphone.
export function soundCheck() {
  const rate = 44100
  const frames = 12 * rate
  const tone = (cycles: number) => Math.sin(2 * Math.PI * cycles)
  let seed = 25
  const noise = () => {
    seed = Math.imul(1664525, seed) + 1013904223 >>> 0
    return seed / 2147483648 - 1
  }
  const sources = ["Drums", "Bass", "Percussion", "FX"]
  const buffers = sources.map(() => new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length: frames }))
  for (let ch = 0; ch < 2; ch++) {
    const [kick, bass, hat, space] = buffers.map((buffer) => buffer.getChannelData(ch))
    for (let i = 0; i < frames; i++) {
      const time = i / rate
      const beat = time % .5
      const tail = Math.min(1, (12 - time) * 8)
      const u = Math.max(0, beat - .145)
      const t = (time + .125) % .25
      kick[i] = .41 * tone(55 * beat + 2.7 * (1 - Math.exp(-60 * beat))) * Math.exp(-16 * beat)
      bass[i] = .16 * (tone(82 * u) + .23 * tone(164 * u)) * Math.sin(Math.PI * u / .355) * tail
      hat[i] = (beat > .25 ? .07 : .15) * noise() * Math.exp(-58 * t) * tail
      const sweep = time % 4
      space[i] = (.041 * tone((315 + ch * 2 + 60 * sweep) * sweep) + .009 * noise()) * Math.sin(Math.PI * sweep / 4) ** 4
    }
  }
  return sources.map((name, i) => makeStem("check-" + i, name, buffers[i]))
}
