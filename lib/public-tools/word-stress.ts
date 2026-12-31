export const acute = "\u0301"
export const isVowel = (letter: string) => /[аеёиоуыэюя]/i.test(letter)
export type StressTables = Record<"class-a" | "locative", Record<string, number[]>>
export type StressDictionary = { words: Uint32Array; tables: StressTables }
export type Part = { raw: string; word: string; index: number; mark: number; vowels: number[] }
export type Style = "accent" | "capital" | "plain"

// Keep non-Russian tokens, bracketed Suno instructions and links byte-for-byte.
const tokens = /\[[^\]\n]*\]|(?:https?:\/\/|www\.)\S+|[\wа-яё.+-]+@[\wа-яё.-]+|[\p{L}\p{M}\d_]+/giu

export function splitText(text: string) {
  const parts: Part[] = []
  let end = 0
  function literal(raw: string) {
    if (raw) parts.push({ raw, word: "", index: end, mark: -1, vowels: [] })
  }
  for (const match of text.matchAll(tokens)) {
    const raw = match[0]
    const index = match.index!
    if (!/^[а-яё\u0301]+$/i.test(raw)) continue
    const word = raw.replaceAll(acute, "")
    const vowels = Array.from(word, (letter, i) => isVowel(letter) ? i : -1).filter(i => i >= 0)
    if (!vowels.length) continue
    literal(text.slice(end, index))
    const explicit = raw.search(/[аеёиоуыэюя]\u0301/i)
    parts.push({ raw, word, index, vowels, mark: explicit >= 0 ? explicit : word.search(/ё/i) })
    end = index + raw.length
  }
  literal(text.slice(end))
  return parts
}

export function marked(word: string, index: number) {
  if (index < 0 || !isVowel(word[index]) || /ё/i.test(word[index])) return word
  return word.slice(0, index + 1) + acute + word.slice(index + 1)
}

export function formatText(parts: Part[], style: Style) {
  return parts.map(({ word, raw, mark }) => {
    if (!word || style === "accent") return raw
    if (style === "plain" || mark < 0) return word
    return word.slice(0, mark) + word[mark].toUpperCase() + word.slice(mark + 1)
  }).join("")
}

// Each node stores edge count and distance to the stressed vowel from the end.
// The lower six bits of an edge encode its letter, the rest point to a node.
export function lookup(words: Uint32Array, word: string) {
  let node = words[1]
  for (const letter of word) {
    const key = letter === "ё" ? 32 : letter.charCodeAt(0) - 1072
    const stop = node + (words[node] >>> 8)
    let i = node + 1
    while (i <= stop && (words[i] & 63) !== key) i++
    if (i > stop) return -1
    node = words[i] >>> 6
  }
  const offset = words[node] & 255
  return offset ? word.length - offset : -1
}

const ambiguous = new Set("замок замка замку замком замки плачу стоит стою мука муки атлас хлопок ирис орган пропасть дорога дорогой дорогу парить уже потом села выкупать белки вести духи косы кружки стрелки большая больший узнаю передохнуть вырезать видение горе двери степи звезды слезы".split(" "))
const genitive = /^(без|для|до|из|от|около|у|возле|вокруг|после|кроме|вместо|нет|из-за|этого|моего|твоего|нашего|твоей|моей|одной|этой|своей)$/

function clause(parts: Part[], i: number) {
  const left = parts.slice(Math.max(0, i - 6), i).map(p => p.raw).join("").split(/[,.!?;:\n]/).pop()
  const right = parts.slice(i + 1, i + 7).map(p => p.raw).join("").split(/[,.!?;:\n]/)[0]
  return (left + " " + right).toLowerCase().replaceAll(acute, "")
}

function resolve(parts: Part[], i: number, dictionary: StressDictionary) {
  const word = parts[i].word.toLowerCase()
  const { tables, words } = dictionary
  // Single consonant prepositions are part of the uneditable separator.
  const before = parts[i - 1]?.raw.toLowerCase() ?? ""
  const after = parts[i + 1]?.raw.toLowerCase() ?? ""
  const prev = /^[ \t]+$/.test(before) ? parts[i - 2]?.word.toLowerCase()
    : before.match(/(?:^|\s)([вск])[ \t]+$/)?.[1]
  const next = /^[ \t]+$/.test(after) ? parts[i + 2]?.word.toLowerCase()
    : after.match(/^[ \t]+([вск])\s/)?.[1]
  const variants = tables["class-a"][word]
  const local = tables.locative[word]
  let position = lookup(words, word)
  if (variants && genitive.test(prev || "")) position = variants[0]
  if (variants && /^(все|эти|мои|наши|твои|свои|ваши|те)$/.test(prev || "")) position = variants[1]
  if (local && /^(в|во|на)$/.test(prev || "")) position = local[0]
  if (word === "горе" && /^(на|по|к)$/.test(prev || "")) position = 3
  if (word === "двери" && /^(у|к|от|возле|на|в|около|до)$/.test(prev || "")) position = 4
  if (word === "степи" && /^(в|по)$/.test(prev || "")) position = 4
  if ((word === "звезды" || word === "слезы") && !genitive.test(prev || "")) position = parts[i].vowels[0]
  if (/^свекл[аыуе]$/.test(word)) position = 2
  if (word === "слова" && !genitive.test(prev || "") && !/^(два|три|четыре|ни)$/.test(prev || "")) position = 4
  if (word === "города" && /^(огни|центр|улицы|улица|край|шум)$/.test(prev || "")) position = 1
  if (/^зам(ок|ка|ку|ком|ки)$/.test(word)) {
    // Limit cues to the nearby clause so that two readings can coexist in one line.
    const cues = clause(parts, i)
    if (/ключ|двер|запер|закр|откр|навесн|защёлк|затвор/.test(cues)) position = parts[i].vowels[1]
    else if (/башн|корол|принц|рыцар|дворец|древн|старин|скал|горе|крепост|средневек/.test(cues)) position = 1
  }
  if (word === "плачу") {
    if (next === "за" || /деньг|картой|наличн|монет|счёт|рубл/.test(clause(parts, i))) position = 4
    else position = 2
  }
  if (word === "стоит" && (prev === "сколько" || next === "ли")) position = 2
  if (word === "стоит" && /^(на|у|в|под|перед|возле)$/.test(next || "")) position = 3
  if (word === "дома" && /^(я|мы|ты|он|она|они|остался|осталась|буду|быть)$/.test(prev || "")) position = 1
  if (word === "дорога" && next === "мне") position = 5
  return { position, uncertain: !!variants || !!local || ambiguous.has(word) }
}

export function analyze(parts: Part[], dict: StressDictionary | undefined) {
  return parts.map((p, i) => {
    if (!p.word || !dict || p.vowels.length < 2 || /ё/i.test(p.word)) return { position: -1, uncertain: false }
    return resolve(parts, i, dict)
  })
}

export function applyStress(parts: Part[], dict: StressDictionary) {
  const suggestions = analyze(parts, dict)
  return parts.map((p, i) => {
    const { position } = suggestions[i]
    if (p.mark >= 0 || position < 0 || !p.vowels.includes(position)) return p.raw
    return marked(p.word, position)
  }).join("")
}

let loading: Promise<StressDictionary> | undefined
export function getStressDictionary() {
  if (!loading) loading = (async () => {
    const [data, variants] = await Promise.all([fetch("/stress/ru-v1.bin"), fetch("/stress/variants-v1.json")])
    if (!data.ok || !data.body || !variants.ok) throw new Error()
    const decoded = data.body.pipeThrough(new DecompressionStream("gzip"))
    const words = new Uint32Array(await new Response(decoded).arrayBuffer())
    const tables: StressTables = await variants.json()
    if (words[0] !== 0x504d5331 || words[1] >= words.length || !tables.locative || !tables["class-a"]) throw new Error()
    return { words, tables }
  })().catch(error => { loading = undefined; throw error })
  return loading
}
