import test from "node:test"
import assert from "node:assert/strict"
import {
  checks, duetParts, examples, finalText, makeSong, moveSection, readDraft, renderPrompt, schedule, textFile,
} from "./prompt-arrangement"
import { AI_TRACKS_LIMITS } from "../ai-tracks-config"
import { promptGuide, recommendations } from "./prompt-guide"
import { instrumentNames, styles } from "./prompt-palette"

test("Подборки покрывают все жанры и не повторяют уже выбранные партии", () => {
  for (const genre of Object.keys(styles)) {
    const [set] = recommendations({ ...makeSong(), genre, band: [] })
    assert.equal(set.genre, genre)
    assert.ok(set.picks.every(item => Object.hasOwn(instrumentNames, item)))
  }
  const song = { ...makeSong(), genre: "джаз", blend: "drum and bass" }
  const sets = recommendations(song)
  assert.equal(sets.length, 2)
  assert.ok(sets[0].picks.includes("Саксофон"))
  assert.ok(!sets[0].picks.includes("Щётки"))
  assert.ok(sets[1].picks.includes("Риз"))
})

test("Разбор учитывает только присутствующие в результате настройки и вокал", () => {
  const song = { ...makeSong(), voice: "Дуэт", key: "C minor" }
  const fields = renderPrompt(song)
  const guide = promptGuide(song, fields)
  assert.ok(guide.core.includes("Дуэт"))
  assert.ok(guide.wishes.includes("C minor"))
  assert.ok(guide.tips.some(tip => tip.includes("двух голосов")))
  const revised = promptGuide(song, { ...fields, style: "instrumental", lyrics: "Строка" })
  assert.deepEqual(revised.core, [])
  assert.deepEqual(revised.wishes, [])
  assert.ok(revised.tips[0].includes("инструментальный"))
})

test("Все примеры подходят для переноса в студию", () => {
  examples.forEach((_, i) => {
    const song = makeSong(i)
    const result = renderPrompt(song)
    assert.ok(result.idea.length > 0 && result.idea.length <= AI_TRACKS_LIMITS.ideaMax)
    assert.ok(result.style && result.lyrics && !result.style.includes("undefined"))
    assert.doesNotMatch(result.style, /[а-яё]/i)
    assert.deepEqual(checks(song, result), [])
  })
})

test("Структура переносит слова вместе с партией, учитывает паузу и размер", () => {
  const song = makeSong()
  song.bpm = "120"
  song.beats = 3
  song.printTempo = false
  song.sections[1].words = "Строка А\nСтрока Б"
  song.sections = moveSection(song.sections, 1, 0)
  assert.equal(song.sections[0].words, "Строка А\nСтрока Б")
  assert.equal(schedule(song).places[1], 18)
  assert.equal(schedule(song).seconds, 102)
  const { style, lyrics } = renderPrompt(song)
  assert.match(lyrics, /^\[Verse 1 \| 12 bars \| restrained\]\nСтрока А\nСтрока Б/)
  assert.match(lyrics, /\[Verse 2/)
  assert.match(style, /3\/4/)
  assert.doesNotMatch(style, /BPM/)
  assert.equal(moveSection(song.sections, 0, -1), song.sections)
})

test("Без вокала слова, язык и вокальные роли не попадают в автоматический результат", () => {
  const song = makeSong()
  song.sections = duetParts(song.sections)
  song.sections[1].words = "Текст"
  song.voice = "Без вокала"
  song.extraExclusions = "rap, RAP, vocals"
  const result = renderPrompt(song)
  assert.doesNotMatch(result.lyrics, /Текст|female|male|duet/)
  assert.doesNotMatch(result.style, /Russian|female/)
  assert.equal(result.exclude, "vocals, rap")
  assert.equal(song.sections[1].words, "Текст")
  song.voice = "Дуэт"
  const vocals = renderPrompt(song)
  assert.match(vocals.lyrics, /female lead/)
  assert.match(vocals.lyrics, /male lead/)
  assert.match(vocals.lyrics, /vocal duet/)
  assert.match(vocals.lyrics, /Текст/)
})

test("Ручная правка остаётся при смене настроек и восстановлении черновика", () => {
  const song = makeSong()
  song.band[0].role = "Мелодия"
  song.extraExclusions = "acoustic guitar"
  const generated = renderPrompt(song)
  assert.match(generated.style, /acoustic guitar carrying the melody/)
  assert.ok(checks(song, generated).length)
  const edits = { style: { text: "my choice", instrumental: true } }
  const recovered = readDraft(JSON.stringify({ song, edits }))
  assert.deepEqual(recovered, { song, edits })
  const manual = finalText(generated, edits)
  assert.equal(manual.style, "my choice")
  assert.equal(manual.lyrics, generated.lyrics)
  assert.match(textFile(manual), /Style\nmy choice\n\nLyrics/)
  assert.equal(readDraft("!"), null)
  assert.equal(readDraft(JSON.stringify({ song: { ...song, sections: [song.sections[0], song.sections[0]] }, edits })), null)
})
