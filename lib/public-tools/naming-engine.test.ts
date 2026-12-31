import test from "node:test"
import assert from "node:assert/strict"
import { generateNames, namingFormats, namingKey, sourceError, type Options } from "./naming-engine"
import { clearNamingChoice, keepNamingChoice, readNamingChoice, validChoice } from "./naming-handoff"
import { styles, themes } from "./naming-words"

for (const kind of ["artist", "song"] as const) {
  test("Six unique suggestions, no immediate repeats, source retained: " + kind, () => {
    const choices = kind === "artist" ? styles : themes
    for (const language of ["ru", "en"] as const) {
      for (const direction of choices.keys()) {
        for (const format of namingFormats[kind].keys()) {
          for (const source of ["", language === "ru" ? "Север" : "North"]) {
            const options: Options = { kind, language, direction, format, source }
            const batch = generateNames(options, [], () => .22)
            const next = generateNames(options, batch, () => .22)
            assert.equal(batch.length, 6)
            assert.equal(next.length, 6)
            assert.equal(new Set([...batch, ...next].map(namingKey)).size, 12, JSON.stringify(options))
            for (const value of [...batch, ...next]) {
              assert.ok(validChoice(kind, value))
              assert.ok(namingKey(value).includes(namingKey(source)))
              assert.doesNotMatch(value, language === "ru" ? /[a-z]/i : /[а-яё]/i)
              if (kind === "artist" && (format === 1 || format === 2)) assert.equal(value.split(" ").length, format)
            }
          }
        }
      }
    }
  })
}

test("A phrase works for songs. Artists need one word. Invisible controls are rejected.", () => {
  const options: Options = { kind: "song", language: "ru", direction: 1, format: 0, source: "  Первая    капля  " }
  assert.ok(generateNames(options).every(t => namingKey(t).includes("первая капля")))
  assert.ok(sourceError({ ...options, kind: "artist" }))
  for (const value of ["\u200BЛина", "…", "а".repeat(47)]) assert.deepEqual(generateNames({ ...options, source: value }), [])
  assert.equal(sourceError({ ...options, kind: "artist", source: "DJ-Sky" }), "")
})

test("Transfers are scoped, opt-in and expire after 30 minutes", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")
  const data = new Map<string, string>()
  try {
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
      getItem: (key: string) => data.get(key),
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    } })
    assert.equal(keepNamingChoice("artist", "Панорама"), true)
    assert.equal(readNamingChoice("song"), "")
    assert.equal(keepNamingChoice("song", "Ночное небо"), true)
    assert.equal(readNamingChoice("artist"), "Панорама")
    clearNamingChoice("artist")
    assert.equal(readNamingChoice("artist"), "")
    assert.equal(readNamingChoice("song"), "Ночное небо")
    for (const [k,v] of data) data.set(k, JSON.stringify({ ...JSON.parse(v), expires: Date.now() - 1 }))
    assert.equal(readNamingChoice("song"), "")
    assert.equal(data.size, 0)
    assert.equal(keepNamingChoice("artist", ""), false)
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw new Error("blocked") } })
    assert.equal(keepNamingChoice("song", "Искра"), false)
    assert.equal(readNamingChoice("song"), "")
  } finally {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original)
    else Reflect.deleteProperty(globalThis, "sessionStorage")
  }
})
