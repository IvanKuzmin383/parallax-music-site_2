import { normalizeArtistForPolicy } from "../artist-name-normalize"
import { validChoice, type NamingKind } from "./naming-handoff"
import { artistWords, mononyms, titleWords } from "./naming-words"

export type Language = "ru" | "en"
export type Options = {
  kind: NamingKind
  language: Language
  direction: number
  format: number
  source: string
}

export const namingKey = (name: string) => normalizeArtistForPolicy(name).replace(/ё/g, "е")

export const namingFormats = {
  artist: ["Разные", "Одно слово", "Два слова", "Название группы"],
  song: ["Разные", "Образ", "Два образа", "Фраза"],
}

export function sourceError({ kind, source }: Options) {
  const clean = source.normalize("NFC").trim()
  if (!clean) return ""
  if (clean.length > (kind === "artist" ? 22 : 46)) return "Сократите основу."
  if (!/[\p{L}\p{N}]/u.test(clean) || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(clean)) {
    return "Введите слово из букв или цифр."
  }
  if (kind === "artist" && !/^[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*$/u.test(clean)) {
    return "Для псевдонима возьмите одно слово без пробелов."
  }
  return ""
}

function capital(word: string) {
  const chars = Array.from(word)
  return (chars[0]?.toUpperCase() ?? "") + chars.slice(1).join("")
}

function matches(a: string, b: string) {
  const words = (s: string) => namingKey(s).split(/\s+/).filter(w => w.length > 2 && w !== "the" && w !== "and")
  const left = words(a)
  return words(b).some(w => left.includes(w))
}

function artistPools({ language, source, direction }: Options) {
  const [leads, tails, collectives] = artistWords[language][direction]
  const starts = source ? [capital(source)] : leads.split(" ")
  const { prefixes, suffixes, bandStarts } = mononyms[language]
  const solo: string[] = [], pair: string[] = [], band: string[] = []
  for (const lead of starts) {
    // Limit doubled letters at joins. Keep abbreviations in the spelling the artist chose.
    const middle = lead === lead.toUpperCase() ? lead : lead.toLowerCase()
    for (const suffix of suffixes.split(" ")) {
      if (!lead.toLowerCase().endsWith(suffix[0])) solo.push(lead + suffix)
    }
    const themed = tails.split(" ").filter(word => word.length <= 5 && !word.endsWith("ь"))
    for (const prefix of [...prefixes.split(" "), ...themed]) {
      if (!matches(prefix, lead) && !prefix.toLowerCase().endsWith(middle[0])) solo.push(prefix + middle)
    }
    for (const tail of tails.split(" ")) {
      if (!matches(lead, tail)) pair.push(lead + " " + tail)
    }
    for (const group of collectives.split(",")) {
      if (!matches(lead, group)) band.push(lead + (language === "ru" ? " и " : " & the ") + group)
    }
    for (const prefix of bandStarts.split(",")) {
      if (!matches(prefix, lead)) band.push(prefix + " " + lead)
    }
  }
  return [solo, pair, band]
}

function titlePools({ language, source, direction }: Options) {
  const [motifs, scenes, pairs, lines] = titleWords[language][direction]
  const images: string[] = [], duos: string[] = []
  const ru = language === "ru"
  const words = source ? [capital(source)] : motifs.split(",")
  for (const word of words) {
    for (const scene of scenes.split(",")) {
      if (!matches(word, scene)) images.push(word + " " + scene)
    }
    for (const image of pairs.split(",")) {
      if (!matches(word, image)) duos.push(word + (ru ? " и " : " and ") + image)
    }
  }
  if (!source) return [images, duos, lines.split(",").map(line => line.replaceAll("~", ","))]
  const keyword = ru && source === source.toLowerCase() ? source : capital(source)
  const frames = ru
    ? ["А если", "Пусть будет", "Где же", "Это всё", "Там, где", "И снова", "Однажды", "Всё ещё", "Сначала", "Здесь только", "И всё-таки", "Где-то рядом"]
    : ["Maybe", "All I See Is", "I Call It", "Give Me", "There Goes", "Show Me", "Somewhere Near", "I Remember", "Just", "Some Call It", "Still", "Here Comes"]
  const phrases = frames.filter(f => !matches(f, keyword)).map(f => f + " " + keyword)
  for (const scene of scenes.split(",")) {
    if (!matches(keyword, scene)) phrases.push((ru ? "Ты и " : "You and ") + keyword + " " + scene)
  }
  return [images, duos, phrases]
}

function shuffle(items: string[], random: () => number) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
}

// Prefer unseen results. If a small themed set runs out, recycle oldest batches first.
export function generateNames(options: Options, previous: string[] = [], random = Math.random) {
  if (sourceError(options)) return []
  const config = { ...options, source: options.source.trim().normalize("NFC").replace(/\s+/gu, " ") }
  const pools = config.kind === "artist" ? artistPools(config) : titlePools(config)
  const selected = options.format ? [pools[options.format - 1]] : pools
  const recency = new Map(previous.map((s, i) => [namingKey(s), i + 1]))
  const age = (s: string) => recency.get(namingKey(s)) || 0
  for (const pool of selected) {
    shuffle(pool, random)
    pool.sort((a, b) => age(b) - age(a))
  }
  const results: string[] = []
  const seen = new Set<string>()
  while (selected.some(pool => pool.length) && results.length < 6) {
    for (const pool of selected) {
      const value = pool.pop()
      if (!value) continue
      const key = namingKey(value)
      if (validChoice(config.kind, value) && !seen.has(key)) {
        seen.add(key)
        results.push(value)
        if (results.length === 6) break
      }
    }
  }
  return results
}
