import { normalizeArtistForPolicy } from "../artist-name-normalize"

export type Catalog = "apple" | "yandex" | "spotify"
export type ArtistProfile = { id: string; name: string; url: string }
export type MatchKind = "exact" | "variant" | "similar"

export function normalizeArtistInput(raw: string): string {
  if (typeof raw !== "string" || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(raw)) return ""
  const name = raw.normalize("NFC").trim().replace(/\s+/gu, " ")
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(name) || Array.from(name).length > 90) return ""
  return name
}

// Preserve punctuation and case for catalog searches, unlike URL slugs.
const latin: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh",
  з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
}

function transliterate(name: string) {
  return name.replace(/[а-яё]/gi, (ch) => {
    const lower = ch.toLowerCase()
    const value = latin[lower]
    return lower === ch ? value : value.slice(0, 1).toUpperCase() + value.slice(1)
  })
}

const foldYo = (name: string) => name.replace(/ё/g, "е").replace(/Ё/g, "Е")

export function nameVariants(name: string, alternative = ""): string[] {
  const primary = normalizeArtistInput(name)
  const other = normalizeArtistInput(alternative)
  if (!primary || (!other && alternative !== "")) return []
  const variants = new Map<string, string>()
  function add(raw: string) {
    const value = normalizeArtistInput(raw)
    const key = normalizeArtistForPolicy(value)
    if (value && !variants.has(key) && variants.size < 4) variants.set(key, value)
  }
  add(primary)
  add(other)
  for (const value of [primary, other]) {
    add(transliterate(value))
    add(foldYo(value))
    add(transliterate(foldYo(value)))
  }
  return [...variants.values()]
}

const lookalikes: Record<string, string> = {
  а: "a", в: "b", е: "e", к: "k", м: "m", н: "h", о: "o", р: "p",
  с: "c", т: "t", у: "y", х: "x", і: "i", ј: "j",
}

function keys(name: string) {
  const compact = normalizeArtistForPolicy(name).replace(/ /g, "")
  const base = foldYo(compact)
  return {
    base,
    visual: base.replace(/[авекмнорстухіј]/g, (ch) => lookalikes[ch]),
    latin: [transliterate(compact), transliterate(base)],
  }
}

// Bounded optimal string alignment distance. One adjacent transposition
// counts as one typo. Don't infer a typo from symbols or numbers alone.
function typo(a: string, b: string): boolean {
  const left = Array.from(a)
  const right = Array.from(b)
  if (Math.abs(left.length - right.length) > 2) return false
  if (a.replace(/\p{L}/gu, "") !== b.replace(/\p{L}/gu, "")) return false
  const letters = Math.min(a.match(/\p{L}/gu)?.length ?? 0, b.match(/\p{L}/gu)?.length ?? 0)
  const limit = letters >= 10 ? 2 : 1
  if (letters < 5 || Math.abs(left.length - right.length) > limit) return false
  let previous: number[] = []
  let row = Array.from({ length: right.length + 1 }, (_, i) => i)
  for (let i = 1; i <= left.length; i++) {
    const next = [i]
    for (let j = 1; j <= right.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(left[i - 1] !== right[j - 1]))
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        next[j] = Math.min(next[j], previous[j - 2] + 1)
      }
    }
    if (Math.min(...next) > limit) return false
    previous = row
    row = next
  }
  return row[right.length] <= limit
}

export function matchArtist(name: string, variants: string[], candidate: string): MatchKind | null {
  const primary = normalizeArtistInput(name)
  const found = normalizeArtistInput(candidate)
  if (!primary || !found) return null
  if (normalizeArtistForPolicy(primary) === normalizeArtistForPolicy(found)) return "exact"
  const target = keys(found)
  const sources = new Set([primary, ...variants.slice(0, 4).map(normalizeArtistInput)])
  let similar = false
  for (const value of sources) {
    if (!value) continue
    const source = keys(value)
    if (source.visual === target.visual ||
        source.latin.includes(target.base) || target.latin.includes(source.base)) return "variant"
    if (!similar) similar = typo(source.base, target.base)
  }
  return similar ? "similar" : null
}
