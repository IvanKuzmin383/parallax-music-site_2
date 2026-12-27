import { windowSamples } from "./yamnet"

export const sampleRate = 16000
export const minSeconds = 5

// AudioSet indices, not a hierarchy. Related labels can occur together.
const labels: Record<number, [string, string]> = {
  211: ["Поп", "Pop"], 212: ["Хип-хоп", "Hip hop"], 214: ["Рок", "Rock"],
  215: ["Хеви-метал", "Heavy metal"], 216: ["Панк-рок", "Punk rock"], 217: ["Гранж", "Grunge"],
  218: ["Прогрессивный рок", "Progressive rock"], 219: ["Рок-н-ролл", "Rock and roll"],
  220: ["Психоделический рок", "Psychedelic rock"], 221: ["Ритм-н-блюз", "R&B"],
  222: ["Соул", "Soul"], 223: ["Регги", "Reggae"], 224: ["Кантри", "Country"],
  225: ["Свинг", "Swing"], 226: ["Блюграсс", "Bluegrass"], 227: ["Фанк", "Funk"],
  228: ["Фолк", "Folk"], 230: ["Джаз", "Jazz"], 231: ["Диско", "Disco"],
  232: ["Классика", "Classical"], 233: ["Опера", "Opera"], 234: ["Электронная музыка", "Electronic"],
  235: ["Хаус", "House"], 236: ["Техно", "Techno"], 237: ["Дабстеп", "Dubstep"],
  238: ["Драм-н-бейс", "Drum and bass"], 239: ["Электроника", "Electronica"],
  240: ["Танцевальная электроника", "EDM"], 241: ["Эмбиент", "Ambient"], 242: ["Транс", "Trance"],
  243: ["Латино", "Latin"], 244: ["Сальса", "Salsa"], 245: ["Фламенко", "Flamenco"],
  246: ["Блюз", "Blues"], 248: ["Нью-эйдж", "New age"], 250: ["А капелла", "A cappella"],
  252: ["Афробит", "Afrobeat"], 254: ["Госпел", "Gospel"], 258: ["Ска", "Ska"],
  260: ["Инди", "Indie"], 269: ["Танцевальная музыка", "Dance"],
}

const sounds: Record<number, string> = {
  24: "Вокал", 25: "Хор", 31: "Рэп", 135: "Гитара", 136: "Электрогитара", 137: "Бас-гитара",
  138: "Акустическая гитара", 148: "Фортепиано", 153: "Синтезатор", 156: "Перкуссия",
  157: "Ударная установка", 159: "Барабаны", 179: "Оркестр", 180: "Духовые",
  185: "Струнные", 186: "Скрипка", 191: "Флейта", 192: "Саксофон",
}

export type GenreSample = { time: number; samples: Float32Array }
export type Observation = { time: number; scores: Float32Array }
export type GenreResult = ReturnType<typeof summarizeGenres>

// Sample separate parts of the source. Try alternatives within each interval
// when the centre falls in silence. Avoid cancellation on opposite-phase mixes.
export function sampleRecording(audio: Pick<AudioBuffer, "length" | "numberOfChannels" | "getChannelData">,
  start: number, end: number) {
  const first = Math.max(0, Math.round(start * sampleRate))
  const length = Math.min(audio.length, Math.round(end * sampleRate)) - first
  const count = Math.min(18, Math.floor(length / windowSamples))
  const left = audio.getChannelData(0)
  const right = audio.numberOfChannels === 2 ? audio.getChannelData(1) : left
  const windows: GenreSample[] = []
  for (let i = 0; i < count; i++) {
    const span = length / count
    for (const fraction of [.5, .15, .85]) {
      const offset = first + Math.floor(span * i + (span - windowSamples) * fraction)
      const samples = new Float32Array(windowSamples)
      let mix = 0, l = 0, r = 0
      for (let j = 0; j < windowSamples; j++) {
        const a = left[offset + j], b = right[offset + j]
        samples[j] = .5 * (a + b)
        mix += samples[j] ** 2
        l += a * a
        r += b * b
      }
      if (Math.max(l, r) < windowSamples * 1e-6) continue
      if (mix < .05 * Math.max(l, r)) samples.set((l > r ? left : right).subarray(offset, offset + windowSamples))
      windows.push({ time: offset / sampleRate, samples })
      break
    }
  }
  return windows
}

export function summarizeGenres(frames: Observation[]) {
  // Scores are independent, uncalibrated outputs. Never turn them into a
  // percentage of the track. Cap outliers and require repeated evidence.
  const music = frames.filter(f => f.scores[132] >= .25)
  const enough = music.length >= Math.max(3, frames.length / 3)
  const genres = enough ? Object.keys(labels).map(Number).map(id => {
    const [name, english] = labels[id]
    const hits = music.filter(f => f.scores[id] >= .01).sort((a, b) => b.scores[id] - a.scores[id])
    const score = music.reduce((sum, f) => sum + Math.min(.25, f.scores[id]), 0) / music.length
    return { name, english, score, hits: hits.length, time: hits[0]?.time ?? 0 }
  }).filter(item => item.hits >= 2 && item.score >= .009)
    .sort((a, b) => b.score - a.score)
    .filter((item, i, list) => item.score >= list[0].score * .26).slice(0, 3) : []
  const timbres = enough ? Object.keys(sounds).map(Number).map(id => ({
    name: sounds[id], hits: music.filter(f => f.scores[id] > .05).length,
  })).filter(item => item.hits >= 2).sort((a, b) => b.hits - a.hits).slice(0, 4) : []
  return {
    genres, timbres, count: music.length, total: frames.length,
    weak: !genres.length || genres[0].score < .03 || genres[0].hits < music.length / 3 ||
      (genres.length > 1 && genres[0].score < genres[1].score * 1.15),
    enough,
  }
}
