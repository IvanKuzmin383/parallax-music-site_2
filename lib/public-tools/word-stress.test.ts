import test from "node:test"
import assert from "node:assert/strict"
import { gunzipSync } from "node:zlib"
import { readFileSync } from "node:fs"
import { analyze, applyStress, formatText, marked, splitText } from "./word-stress"

const data = gunzipSync(readFileSync("public/stress/ru-v1.bin"))
const dict = {
  words: new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4),
  tables: JSON.parse(readFileSync("public/stress/variants-v1.json", "utf8")),
}
const apply = (input: string) => applyStress(splitText(input), dict)

test("dictionary, case and non-Russian elements", () => {
  assert.equal(dict.words[2], 2942331)
  assert.equal(apply("[Куплет 1]\nМузыка, молоко!\n\n[Chorus]\nЕщё, ЗВОНИТ, красивее. Hey!"),
    "[Куплет 1]\nМу́зыка, молоко́!\n\n[Chorus]\nЕщё, ЗВОНИ́Т, краси́вее. Hey!")
  const input = "[Тихий голос]  https://пример.рф/слова 2\nмолоко́\n\nвсё  🙂 ко́шка"
  assert.equal(apply(input), input)
  assert.equal(apply("солнце и небо"), "со́лнце и не́бо")
})

test("homographs use local cues, are individually correctable and marked for review", () => {
  const example = "На горе старинный замок.\nНа двери висит замок.\nЯ плачу от счастья.\nЯ плачу за билет."
  assert.equal(apply(example), "На горе́ стари́нный за́мок.\nНа двери́ виси́т замо́к.\nЯ пла́чу от сча́стья.\nЯ плачу́ за биле́т.")
  assert.equal(apply("в лесу, у окна, мои окна"), "в лесу́, у окна́, мои́ о́кна")
  assert.equal(analyze(splitText("замок"), dict)[0].uncertain, true)
  assert.equal(apply("за́мок замо́к"), "за́мок замо́к")
  assert.equal(apply(apply(example)), apply(example))
})

test("manual corrections, uppercase and removal never modify tags or neighbouring words", () => {
  const parts = splitText("[Купле́т]\nЗа́мок, замо́к!\nBPM 98\nСъёмка")
  assert.equal(formatText(parts, "capital"), "[Купле́т]\nЗАмок, замОк!\nBPM 98\nСъЁмка")
  assert.equal(formatText(parts, "plain"), "[Купле́т]\nЗамок, замок!\nBPM 98\nСъёмка")
  assert.equal(marked("замок", 3), "замо́к")
  assert.equal(marked("замок", 1), "за́мок")
  assert.equal(marked("луна", -1), "луна")
  assert.equal(marked("ёлка", 0), "ёлка")
  assert.equal(apply("прррстараяфжю"), "прррстараяфжю")
})
