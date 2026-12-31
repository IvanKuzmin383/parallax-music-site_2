import test from "node:test"
import assert from "node:assert/strict"
import { makeSong, renderPrompt } from "./prompt-arrangement"
import { deliveries, instrumentNames, styles, timbres } from "./prompt-palette"
import { suggestSound } from "./suno-suggestions"
import { parseTempo } from "./tempo"

test("Звучание каждого жанра доступно по русскому и английскому названию", () => {
  for (const [genre, english] of Object.entries(styles)) {
    const song = { ...makeSong(), genre }
    const result = suggestSound(song)
    assert.ok(result, genre)
    assert.deepEqual(result, suggestSound({ ...song, genre: " " + english.toUpperCase() + " " }))
    const { patch } = result
    assert.ok(parseTempo(patch.bpm))
    assert.ok(patch.delivery && Object.hasOwn(deliveries, patch.delivery))
    assert.ok(patch.timbre && Object.hasOwn(timbres, patch.timbre))
    assert.ok(patch.band.length && patch.band.every(item => Object.hasOwn(instrumentNames, item.name)))
    assert.doesNotMatch(renderPrompt({ ...song, ...patch }).style, /\p{Script=Cyrillic}/u)
  }
  assert.equal(suggestSound({ ...makeSong(), genre: "custom" }), null)
})

test("Жанровый вариант сохраняет роли общих партий, слова, секции и выбор голоса", () => {
  const song = {
    ...makeSong(), genre: "Джаз", blend: "Драм-н-бейс", voice: "Дуэт",
    band: [{ name: "Контрабас", role: "Соло" }],
  }
  song.sections[1].words = "Мой куплет"
  const choice = suggestSound(song)
  assert.ok(choice)
  const { patch } = choice
  assert.deepEqual(Object.keys(patch).sort(), ["band", "bpm", "delivery", "timbre"])
  assert.ok(patch.band.some(p => p.name === "Контрабас" && p.role === "Соло"))
  assert.ok(patch.band.some(p => p.name === "Риз"))
  assert.equal(new Set(patch.band.map(p => p.name)).size, patch.band.length)
  const next = { ...song, ...patch }
  assert.equal(next.voice, "Дуэт")
  assert.equal(next.sections[1].words, "Мой куплет")
  assert.deepEqual(suggestSound(next), choice)
  const instrumental = suggestSound({ ...song, voice: "Без вокала" })
  assert.ok(instrumental)
  assert.deepEqual(Object.keys(instrumental.patch).sort(), ["band", "bpm"])
})
