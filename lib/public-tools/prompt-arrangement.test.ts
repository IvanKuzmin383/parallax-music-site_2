import test from "node:test"
import assert from "node:assert/strict"
import {
  applyPattern, checks, compilePrompt, duetParts, examples, finalText, makeSong, moveSection, readDraft, renderPrompt, schedule, templates, textFile, untranslated,
} from "./prompt-arrangement"
import { AI_TRACKS_LIMITS } from "../ai-tracks-config"
import { promptGuide, recommendations } from "./prompt-guide"
import { arrangementTags, backing, instrumentNames, styles } from "./prompt-palette"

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
    assert.doesNotMatch(textFile(result) + result.idea, /\p{Script=Cyrillic}/u)
    assert.deepEqual(untranslated(song), [])
    assert.deepEqual(checks(song, result), [])
  })
})

test("Структура переносит слова вместе с партией, учитывает паузу и размер", () => {
  const song = makeSong()
  song.bpm = "120"
  song.beats = 3
  song.printTempo = false
  song.printBars = true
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

test("Результат каждой схемы на английском, такты включаются отдельно", () => {
  for (const template of templates) {
    const song = { ...makeSong(), sections: applyPattern(template) }
    const { output, untranslated } = compilePrompt(song)
    assert.doesNotMatch(textFile(output) + output.idea, /\p{Script=Cyrillic}/u)
    assert.deepEqual(untranslated, [])
    assert.doesNotMatch(output.lyrics, /\d+ bars?/)
    assert.equal(output.lyrics.split("\n\n").length, song.sections.length)
    assert.match(renderPrompt({ ...song, printBars: true }).lyrics, /\d+ bars?/)
  }
})

test("Старые подписи и режим тактов мигрируют без изменения авторских слов", () => {
  const song = makeSong()
  delete song.printBars
  song.sections[2].kind = "Подводка"
  song.sections[4].kind = "После припева"
  song.sections[2].words = "  Моя строка\nЕщё одна"
  const restored = readDraft(JSON.stringify({ song, edits: {} }))
  assert.ok(restored)
  assert.equal(restored.song.sections[2].kind, "Предприпев")
  assert.equal(restored.song.sections[4].kind, "Постприпев")
  assert.match(renderPrompt(restored.song).lyrics, /\[Pre-Chorus \| 4 bars \| crescendo\]\n  Моя строка\nЕщё одна/)
  assert.match(renderPrompt(restored.song).lyrics, /\[Post-Chorus \| 12 bars\]/)
})

test("Дуэт сохраняет голос куплета в предприпеве и объединяет голоса в постприпеве", () => {
  const sections = duetParts(applyPattern("Поп с постприпевом"))
  assert.deepEqual(sections.slice(1, 7).map(s => s.singer), ["Женский", "Женский", "Дуэт", "Дуэт", "Мужской", "Мужской"])
})

test("Настройки секции не смешиваются с текстом и не добавляют бэки в инструментал", () => {
  const song = makeSong()
  song.sections[1].backing = "Даблы"
  song.sections[1].arrangementTags = ["Без барабанов", "Рифф"]
  const draft = { song, edits: {} }
  assert.deepEqual(readDraft(JSON.stringify(draft)), draft)
  assert.match(renderPrompt(song).lyrics, /\[Verse 1 \| restrained, double-tracked lead, drums drop out, guitar riff\]/)
  const instrumental = renderPrompt({ ...song, voice: "Без вокала" })
  assert.doesNotMatch(instrumental.lyrics, /double-tracked/)
  assert.match(instrumental.lyrics, /drums drop out, guitar riff/)
  song.sections[1].arrangementTags = Object.keys(arrangementTags)
  for (const label of Object.keys(backing)) {
    song.sections[1].backing = label
    assert.deepEqual(untranslated(song), [])
    assert.doesNotMatch(renderPrompt(song).lyrics, /\p{Script=Cyrillic}/u)
  }
})

test("Свои описания переводятся словарём, неизвестные сохраняются в данных для проверки", () => {
  const song = makeSong()
  song.genre = "поп-рок"
  song.mood = "ностальгия, нежное"
  song.band.push({ name: "тёплый аналоговый волновод", role: "Соло" })
  song.notes = "мощный бас, clean mix, не убирать струнные на рассвете"
  song.extraExclusions = "ГИТАРЫ, крики, glass percussion"
  song.vocalNotes = "шёпотом в куплете"
  song.theme = "Ночной город после дождя"
  song.sections[1].arrangement = "гитарное соло"
  const { output, untranslated: warnings } = compilePrompt(song)
  assert.match(output.style, /pop rock, nostalgic, tender/)
  assert.match(output.style, /powerful bass, clean mix/)
  assert.match(output.style, /whispered in the verse/)
  assert.match(output.lyrics, /guitar solo/)
  assert.match(output.idea, /the city at night after the rain/)
  assert.equal(output.exclude, "guitars, screaming, glass percussion")
  assert.doesNotMatch(textFile(output) + output.idea, /\p{Script=Cyrillic}/u)
  assert.deepEqual(warnings.map(w => w.text), ["тёплый аналоговый волновод", "не убирать струнные на рассвете"])
  assert.equal(song.band.at(-1)?.name, warnings[0].text)
  assert.equal(finalText(output, { style: { text: "Своя правка", instrumental: false } }).style, "Своя правка")
})

test("Список тегов отделён от слов. Экспорт Suno не раскрывает идею из кабинета", () => {
  const song = makeSong()
  song.sections[1].words = "Строка один\n\n[своя метка]\n\nСтрока два"
  const { tags, output } = compilePrompt(song)
  assert.equal(tags.length, song.sections.length)
  assert.equal(tags[1], "[Verse 1 | restrained]")
  assert.equal(tags[2], "[Pre-Chorus | crescendo]")
  assert.ok(output.lyrics.includes(song.sections[1].words))
  const manual = finalText(output, { idea: { text: "Личная заметка", instrumental: false } })
  assert.equal(textFile(manual), "Style\n" + output.style + "\n\nLyrics\n" + output.lyrics + "\n\nExclude\n" + output.exclude)
  assert.doesNotMatch(textFile(manual), /Idea|Личная заметка/)
  assert.equal(manual.idea, "Личная заметка")
})

test("solo, ending and vocal language stay in English and follow section type", () => {
  const song = makeSong()
  song.sections[0] = { ...song.sections[0], kind: "Соло", solo: "Саксофон" }
  song.sections[1] = { ...song.sections[1], kind: "Кода", ending: "Хвост реверберации" }
  const { output, tags } = compilePrompt(song)
  assert.match(output.style, /lyrics in Russian/)
  assert.match(tags[0], /saxophone solo/)
  assert.match(tags[1], /let the reverb tail decay/)
  song.sections[0].kind = "Куплет"
  song.sections[1].kind = "Припев"
  assert.doesNotMatch(renderPrompt(song).lyrics, /saxophone solo|reverb tail/)
})
