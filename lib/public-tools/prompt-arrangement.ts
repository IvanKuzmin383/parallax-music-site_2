import { z } from "zod"
import { AI_TRACKS_LIMITS } from "@/lib/ai-tracks-config"
import { buildPrompt, promptExamples } from "./prompt"
import { parseTempo } from "./tempo"
import {
  deliveries, dynamics, events, excludes, instrumentNames, languages, moods, parts,
  phrase, phrasing, production, roles, singers, styles, timbres,
} from "./prompt-palette"

export const outputNames = { style: "Style", lyrics: "Lyrics", exclude: "Exclude", idea: "Идея" }
export type OutputKey = keyof typeof outputNames
export type Outputs = Record<OutputKey, string>
export const maxSections = 32
export const maxInstruments = 16
export const storageKey = "parallax.tools.suno.arrangement.v1"
const field = z.string().max(120)
const sectionSchema = z.object({
  id: z.number().int().positive().max(1_000_000_000),
  kind: field, bars: z.number().int().min(1).max(64), energy: field,
  singer: field, delivery: field, arrangement: z.string().max(240), event: field, words: z.string().max(5000),
})
const songSchema = z.object({
  genre: field, blend: field, mood: field, bpm: field, printTempo: z.boolean(),
  key: field, beats: z.union([z.literal(3), z.literal(4)]),
  voice: field, language: field, timbre: field, delivery: field, phrasing: field, vocalNotes: z.string().max(240),
  theme: z.string().max(480), notes: z.string().max(360),
  band: z.array(z.object({ name: field, role: field })).max(maxInstruments),
  production: z.array(field).max(32), exclusions: z.array(field).max(32),
  extraExclusions: z.string().max(480), structure: z.string().max(240),
  sections: z.array(sectionSchema).min(1).max(maxSections),
}).refine(({ sections }) => new Set(sections.map(s => s.id)).size === sections.length)
const overrides = z.object({
  text: z.string().max(200_000), instrumental: z.boolean(),
}).optional()
const draftSchema = z.object({
  song: songSchema,
  edits: z.object({ style: overrides, lyrics: overrides, exclude: overrides, idea: overrides }),
})
export type Section = z.infer<typeof sectionSchema>
export type Song = z.infer<typeof songSchema>
export type Draft = z.infer<typeof draftSchema>

export function readDraft(raw: string | null): Draft | null {
  if (!raw || raw.length > 1_500_000) return null
  try {
    const result = draftSchema.safeParse(JSON.parse(raw))
    return result.success ? result.data : null
  } catch { return null }
}

export function newSection(id: number, kind: string, bars = 8): Section {
  return { id, kind, bars, energy: "", singer: "", delivery: "", arrangement: "", words: "", event: "" }
}

type Pattern = [kind: string, bars: number, energy?: string][]
const patterns: Record<string, Pattern> = {
  "Песня": [
    ["Вступление", 4], ["Куплет", 12, "Спокойно"], ["Подводка", 4, "С нарастанием"], ["Припев", 8, "Плотно"],
    ["Куплет", 12], ["Припев", 8], ["Бридж", 8, "На спад"], ["Финал", 8, "На пике"], ["Кода", 4],
  ],
  "Танцевальный трек": [
    ["Вступление", 8], ["Разгон", 8], ["Дроп", 16], ["Пауза", 8], ["Разгон", 8], ["Дроп", 32], ["Кода", 8],
  ],
  "Хук сразу": [["Хук", 4], ["Речитатив", 16], ["Хук", 8], ["Речитатив", 16], ["Хук", 8], ["Кода", 4]],
  "Баллада": [["Куплет", 16], ["Припев", 8], ["Куплет", 16], ["Соло", 8], ["Финал", 16], ["Затухание", 4]],
  "Короткий ролик": [["Хук", 4], ["Разгон", 2], ["Дроп", 8], ["Кода", 2, "С остановкой"]],
  "Кинематографично": [["Вступление", 8, "Едва слышно"], ["Проигрыш", 16, "С нарастанием"], ["Соло", 16], ["Кода", 8, "На спад"]],
  "Одна часть": [["Куплет", 8]],
}
export const templates = Object.keys(patterns)
export function applyPattern(pattern: string) {
  return patterns[pattern].map(([kind, bars, energy], i) => ({ ...newSection(i + 1, kind, bars), energy: energy ?? "" }))
}

export const examples = [
  ...promptExamples,
  { genre: "Дип-хаус", mood: "Мечтательное", bpm: "122", instruments: "Щипковый синт, Саб, Бочка, Шейкер", voice: "Женский", language: "Английский", theme: "Утро у моря после долгой поездки" },
  { genre: "Инди-рок", mood: "Дерзкое", bpm: "146", instruments: "Электрогитара, Бас-гитара, Живые барабаны", voice: "Мужской", language: "Русский", theme: "Решение больше не откладывать жизнь" },
  { genre: "Неоклассика", mood: "Камерное", bpm: "78", instruments: "Пианино с фетром, Виолончель, Скрипка", voice: "Без вокала", language: "Русский", theme: "Старые семейные фотографии" },
]
export function makeSong(index = 0): Song {
  const { genre, mood, bpm, instruments, voice, language, theme } = examples[index]
  return {
    genre, mood, bpm, voice, language, theme, blend: "", key: "", beats: 4, printTempo: true,
    timbre: "", delivery: "", phrasing: "", vocalNotes: "", notes: "", extraExclusions: "", structure: "",
    production: [], exclusions: [],
    band: instruments.split(", ").map(name => ({
      name: Object.keys(instrumentNames).find(key => key.toLowerCase() === name.toLowerCase()) ?? name,
      role: "",
    })),
    sections: applyPattern(templates[[0, 1, 2, 1, 0, 5][index]]),
  }
}

export function moveSection(sections: Section[], from: number, to: number) {
  if (from === to || from < 0 || from >= sections.length || to < 0 || to >= sections.length) return sections
  const next = sections.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export function schedule(song: Song) {
  const bpm = parseTempo(song.bpm)
  let bars = 0
  const places = song.sections.map(section => {
    const start = bars
    bars += section.bars
    return bpm ? start * song.beats * 60 / bpm : null
  })
  return { places, bars, seconds: bpm ? bars * song.beats * 60 / bpm : null }
}

export function duetParts(sections: Section[]) {
  let index = 0
  return sections.map(s => {
    if (s.singer === "Без вокала" || ["Проигрыш", "Соло", "Пауза", "Дроп"].includes(s.kind)) return s
    if (["Припев", "Хук", "Финал"].includes(s.kind)) return { ...s, singer: "Дуэт" }
    if (["Куплет", "Речитатив", "Бридж", "Подводка"].includes(s.kind)) {
      return { ...s, singer: index++ % 2 === 0 ? "Женский" : "Мужской" }
    }
    return s
  })
}

function list(items: string[]) {
  const unique = new Map<string, string>()
  for (const raw of items) {
    const text = raw.trim()
    if (text && !unique.has(text.toLowerCase())) unique.set(text.toLowerCase(), text)
  }
  return [...unique.values()].join(", ")
}

export function renderPrompt(song: Song): Outputs {
  const instrumental = song.voice === "Без вокала"
  const bpm = song.printTempo && parseTempo(song.bpm)
  const style = list([
    phrase(styles, song.genre), song.blend.trim() && "influenced by " + phrase(styles, song.blend),
    ...song.mood.split(",").map(token => phrase(moods, token.trim())),
    bpm ? bpm + " BPM" : "", song.key, song.beats === 3 ? "3/4 time" : "",
    phrase(singers, song.voice),
    ...instrumental ? [] : [
      phrase(languages, song.language), phrase(timbres, song.timbre), phrase(deliveries, song.delivery),
      phrase(phrasing, song.phrasing), song.vocalNotes,
    ],
    ...song.band.map(({ name, role }) => phrase(instrumentNames, name) + (role ? " " + phrase(roles, role) : "")),
    ...song.production.map(term => phrase(production, term)), song.notes,
  ])
  const occurrence = new Map<string, number>()
  const lyrics = song.sections.map(section => {
    const { kind, singer } = section
    const silent = instrumental || singer === "Без вокала"
    const nth = (occurrence.get(kind) ?? 0) + 1
    occurrence.set(kind, nth)
    const number = song.sections.filter(s => s.kind === kind).length > 1 ? " " + nth : ""
    const direction = list([
      phrase(dynamics, section.energy), phrase(events, section.event),
      instrumental ? "" : phrase(singers, singer), silent ? "" : phrase(deliveries, section.delivery),
      section.arrangement,
    ])
    const tag = [phrase(parts, kind) + number, section.bars + (section.bars === 1 ? " bar" : " bars"), direction]
      .filter(Boolean).join(" | ").replace(/[[\]]/g, "")
    return "[" + tag + "]" + (!silent && section.words.trim() ? "\n" + section.words.trim() : "")
  }).join("\n\n")
  const exclude = list([
    instrumental ? "vocals" : "", ...song.exclusions.map(term => phrase(excludes, term)), ...song.extraExclusions.split(/[,\n]/),
  ])
  const idea = buildPrompt({
    genre: list([song.genre, song.blend]), mood: list([song.mood, song.key]), voice: song.voice, language: song.language,
    instruments: list([...song.band.map(s => [s.name, s.role].filter(Boolean).join(" - ")), ...song.production, song.notes]),
    structure: [song.sections.map(s => s.kind + " (" + s.bars + ")").join(", "), song.structure].filter(Boolean).join(". "),
    theme: [song.theme, instrumental ? "" : list([song.timbre, song.delivery, song.phrasing, song.vocalNotes]),
      exclude && "Исключить " + exclude].filter(Boolean).join(". "),
    bpm: bpm ? String(bpm) : "",
  })
  return { style, lyrics, exclude, idea }
}

export function finalText(generated: Outputs, edits: Draft["edits"]): Outputs {
  return {
    style: edits.style?.text ?? generated.style, lyrics: edits.lyrics?.text ?? generated.lyrics,
    exclude: edits.exclude?.text ?? generated.exclude, idea: edits.idea?.text ?? generated.idea,
  }
}

export function textFile(output: Outputs) {
  return (Object.keys(outputNames) as OutputKey[]).map(key => outputNames[key] + "\n" + output[key]).join("\n\n")
}

export function checks(song: Song, output: Outputs) {
  const issues: string[] = []
  const style = output.style.toLowerCase()
  if (!song.genre.trim()) issues.push("Выберите основной жанр или введите свой.")
  if (song.blend.trim() && song.genre.trim().toLowerCase() === song.blend.trim().toLowerCase()) {
    issues.push("Второй жанр совпадает с основным. Можно убрать повтор.")
  }
  if (style.length > AI_TRACKS_LIMITS.styleMax) issues.push("Сократите Style. Начните со второстепенных деталей.")
  if (output.lyrics.length > AI_TRACKS_LIMITS.lyricsMax) issues.push("Длинный текст Lyrics удобнее разделить на несколько частей.")
  if (song.band.length > 6) issues.push("В аранжировке много партий. Выделите мелодию и ритмическую основу.")
  if (song.production.includes("Моно") && song.production.includes("Широкое стерео")) issues.push("Выберите один вариант ширины микса.")
  if (song.production.includes("Сухой микс") && song.production.some(item => ["Большой зал", "Короткая комната"].includes(item))) {
    issues.push("Для сухого микса уберите выбранное пространство.")
  }
  const collisions = output.exclude.toLowerCase().split(/[,\n]/).map(s => s.trim()).filter(s => s && style.includes(s))
  if (collisions.length) issues.push("В Style и Exclude повторяются слова " + collisions.join(", ") + ". Оставьте их в одном поле.")
  if (song.voice === "Без вокала" && song.sections.some(s => s.words.trim())) {
    issues.push("Текст частей сохранён. Чтобы вернуть его в автоматический Lyrics, включите вокал.")
  }
  if (song.voice !== "Без вокала" && song.sections.some(s => s.singer === "Без вокала" && s.words.trim())) {
    issues.push("В частях без вокала строки сохранены, но не попадают в автоматический Lyrics.")
  }
  if (song.printTempo && parseTempo(song.bpm) && song.production.includes("Свободный темп")) issues.push("Для свободного темпа попробуйте отключить BPM в промпте.")
  if (output.exclude.split(",").filter(s => s.trim()).length > 10) issues.push("Оставьте в исключениях только главные ограничения.")
  return issues
}
