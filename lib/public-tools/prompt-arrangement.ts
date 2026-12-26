import { z } from "zod"
import { AI_TRACKS_LIMITS } from "@/lib/ai-tracks-config"
import { promptExamples } from "./prompt"
import { englishCue } from "./prompt-english"
import { parseTempo } from "./tempo"
import {
  arrangementTags, backing, deliveries, dynamics, endings, events, excludes, instrumentNames, languages, moods, parts,
  phrasing, production, roles, singers, styles, timbres, type Palette,
} from "./prompt-palette"

export const outputNames = { style: "Style", lyrics: "Lyrics", exclude: "Exclude", idea: "Idea" }
export type OutputKey = keyof typeof outputNames
export type Outputs = Record<OutputKey, string>
export const maxSections = 32
export const maxInstruments = 16
export const storageKey = "parallax.tools.suno.arrangement.v1"
const field = z.string().max(120)
const sectionSchema = z.object({
  solo: field.optional(), ending: field.optional(),
  arrangementTags: z.array(field).max(32).optional(), backing: field.optional(),
  id: z.number().int().positive().max(1_000_000_000),
  kind: field, bars: z.number().int().min(1).max(64), energy: field,
  singer: field, delivery: field, arrangement: z.string().max(240), event: field, words: z.string().max(5000),
})
const songSchema = z.object({
  genre: field, blend: field, mood: field, bpm: field, printTempo: z.boolean(), printBars: z.boolean().optional(),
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
    if (!result.success) return null
    for (const section of result.data.song.sections) {
      if (section.kind === "Подводка") section.kind = "Предприпев"
      if (section.kind === "После припева") section.kind = "Постприпев"
    }
    return result.data
  } catch { return null }
}

export function newSection(id: number, kind: string, bars = 8): Section {
  return { id, kind, bars, energy: "", singer: "", delivery: "", arrangement: "", words: "", event: "" }
}

type Pattern = [kind: string, bars: number, energy?: string][]
const patterns: Record<string, Pattern> = {
  "Песня": [
    ["Вступление", 4], ["Куплет", 12, "Спокойно"], ["Предприпев", 4, "С нарастанием"], ["Припев", 8, "Плотно"],
    ["Куплет", 12], ["Припев", 8], ["Бридж", 8, "На спад"], ["Финал", 8, "На пике"], ["Кода", 4],
  ],
  "Танцевальный трек": [
    ["Вступление", 8], ["Разгон", 8], ["Дроп", 16], ["Пауза", 8], ["Разгон", 8], ["Дроп", 32], ["Кода", 8],
  ],
  "Хук сразу": [["Хук", 4], ["Речитатив", 16], ["Хук", 8], ["Речитатив", 16], ["Хук", 8], ["Кода", 4]],
  "Баллада": [["Куплет", 16], ["Припев", 8], ["Куплет", 16], ["Соло", 8], ["Финал", 16], ["Затухание", 4]],
  "Короткий ролик": [["Хук", 4], ["Разгон", 2], ["Дроп", 8], ["Кода", 2, "С остановкой"]],
  "Кинематографично": [["Вступление", 8, "Едва слышно"], ["Проигрыш", 16, "С нарастанием"], ["Соло", 16], ["Кода", 8, "На спад"]],
  "Поп с постприпевом": [
    ["Вступление", 4], ["Куплет", 8], ["Предприпев", 4, "С нарастанием"], ["Припев", 8], ["Постприпев", 4],
    ["Куплет", 8], ["Предприпев", 4], ["Припев", 8], ["Бридж", 8], ["Финал", 8, "На пике"], ["Кода", 4],
  ],
  "Рок с соло": [
    ["Инструментальное вступление", 8], ["Куплет", 16], ["Припев", 8], ["Куплет", 16],
    ["Припев", 8], ["Соло", 8], ["Финал", 16], ["Финальный аккорд", 1],
  ],
  "Клубная версия": [
    ["Инструментальное вступление", 16], ["Разгон", 8], ["Дроп", 16], ["Брейкдаун", 8],
    ["Разгон", 8], ["Дроп", 32], ["Инструментальный финал", 16],
  ],
  "Рэп со сменой бита": [
    ["Речитатив", 16], ["Хук", 8], ["Бит", 4], ["Речитатив", 16], ["Хук", 8], ["Кода", 4],
  ],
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
const exampleRoles = [
  ["Аккорды", "Опора", "Пульс"], ["Мелодия", "Опора", "Пульс"], ["Аккорды", "Опора", "Пульс"],
  ["Мелодия", "Опора", "Пульс", "Ответы"], ["Рифф", "Опора", "Пульс"], ["Аккорды", "Ответы", "Мелодия"],
]

export function makeSong(index = 0): Song {
  const { genre, mood, bpm, instruments, voice, language, theme } = examples[index]
  return {
    genre, mood, bpm, voice, language, theme, blend: "", key: "", beats: 4, printTempo: true, printBars: false,
    timbre: "", delivery: "", phrasing: "", vocalNotes: "", notes: "", extraExclusions: "", structure: "",
    production: [], exclusions: [],
    band: instruments.split(", ").map((name, position) => ({
      name: Object.keys(instrumentNames).find(key => key.toLowerCase() === name.toLowerCase()) ?? name,
      role: exampleRoles[index]?.[position] ?? "",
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
    if (["Припев", "Постприпев", "Хук", "Финал"].includes(s.kind)) return { ...s, singer: "Дуэт" }
    if (["Куплет", "Речитатив", "Бридж", "Предприпев"].includes(s.kind)) {
      if (s.kind !== "Предприпев" || index === 0) index++
      return { ...s, singer: index % 2 === 1 ? "Женский" : "Мужской" }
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

export type UntranslatedCue = { field: OutputKey; label: string; text: string }

export function compilePrompt(song: Song) {
  const unknown: UntranslatedCue[] = []
  function cue(field: OutputKey, label: string, value: string, palette?: Palette) {
    return list(value.split(/[,\n;]+/).map(piece => {
      const result = englishCue(piece, palette)
      if (result !== null) return result
      unknown.push({ field, label, text: piece.trim() })
      return ""
    }))
  }
  const styleCue = (label: string, value: string, palette?: Palette) => cue("style", label, value, palette)
  const instrumental = song.voice === "Без вокала"
  const bpm = song.printTempo && parseTempo(song.bpm)
  const blend = styleCue("Второй жанр", song.blend, styles)
  const language = instrumental ? "" : styleCue("Язык", song.language, languages)
  const style = list([
    styleCue("Основной жанр", song.genre, styles), blend && "influenced by " + blend,
    ...song.mood.split(",").map(token => styleCue("Настроение", token, moods)),
    bpm ? bpm + " BPM" : "", styleCue("Тональность", song.key), song.beats === 3 ? "3/4 time" : "",
    styleCue("Вокал", song.voice, singers),
    ...instrumental ? [] : [
      language && "lyrics in " + language, styleCue("Тембр", song.timbre, timbres),
      styleCue("Манера", song.delivery, deliveries), styleCue("Фразировка", song.phrasing, phrasing),
      styleCue("Пожелания к исполнению", song.vocalNotes),
    ],
    ...song.band.map(({ name, role }) => {
      const instrument = styleCue("Инструмент", name, instrumentNames)
      return instrument && [instrument, styleCue("Роль инструмента", role, roles)].filter(Boolean).join(" ")
    }),
    ...song.production.map(term => styleCue("Звучание", term, production)), styleCue("Дополнения к Style", song.notes),
  ])
  const occurrence = new Map<string, number>()
  const sequence: string[] = []
  const tags: string[] = []
  const lyrics = song.sections.map((section, index) => {
    const { kind, singer } = section
    const silent = instrumental || singer === "Без вокала"
    const nth = (occurrence.get(kind) ?? 0) + 1
    occurrence.set(kind, nth)
    const number = song.sections.filter(s => s.kind === kind).length > 1 ? " " + nth : ""
    const sectionCue = (raw: string, palette?: Palette) => cue("lyrics", "Секция " + (index + 1), raw, palette)
    const solo = kind === "Соло" ? sectionCue(section.solo ?? "", instrumentNames) : ""
    const direction = list([
      solo && solo + " solo", ["Финал", "Кода", "Финальный аккорд", "Инструментальный финал", "Затухание"].includes(kind)
        ? sectionCue(section.ending ?? "", endings) : "",
      sectionCue(section.energy, dynamics), sectionCue(section.event, events),
      instrumental ? "" : sectionCue(singer, singers), silent ? "" : sectionCue(section.delivery, deliveries),
      silent ? "" : sectionCue(section.backing ?? "", backing),
      ...(section.arrangementTags ?? []).map(tag => sectionCue(tag, arrangementTags)), sectionCue(section.arrangement),
    ])
    const title = (sectionCue(kind, parts) || "Section") + number
    const bars = song.printBars === false ? "" : section.bars + (section.bars === 1 ? " bar" : " bars")
    sequence.push(title + (bars ? " (" + bars + ")" : ""))
    const tag = [title, bars, direction].filter(Boolean).join(" | ").replace(/[[\]]/g, "")
    const header = "[" + tag + "]"
    tags.push(header)
    return header + (!silent && section.words.trim() ? "\n" + section.words : "")
  }).join("\n\n")
  const exclude = list([
    instrumental ? "vocals" : "", ...song.exclusions.map(term => cue("exclude", "Исключения", term, excludes)),
    ...song.extraExclusions.split(/[,\n;]/).map(term => cue("exclude", "Свои исключения", term, excludes)),
  ])
  const theme = cue("idea", "Тема", song.theme)
  const idea = [
    style, theme && "Theme: " + theme, "Form: " + sequence.join(" / "),
    cue("idea", "Структура", song.structure), exclude && "Avoid: " + exclude,
  ].filter(Boolean).map(text => /[.!?]$/.test(text) ? text : text + ".").join(" ")
  return { output: { style, lyrics, exclude, idea }, untranslated: unknown, tags }
}

export function renderPrompt(song: Song): Outputs {
  return compilePrompt(song).output
}

export function untranslated(song: Song) {
  return compilePrompt(song).untranslated
}

export function finalText(generated: Outputs, edits: Draft["edits"]): Outputs {
  return {
    style: edits.style?.text ?? generated.style, lyrics: edits.lyrics?.text ?? generated.lyrics,
    exclude: edits.exclude?.text ?? generated.exclude, idea: edits.idea?.text ?? generated.idea,
  }
}

export function textFile(output: Outputs) {
  return (["style", "lyrics", "exclude"] as const).map(key => outputNames[key] + "\n" + output[key]).join("\n\n")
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
