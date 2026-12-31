import test from "node:test"
import assert from "node:assert/strict"
import { matchArtist, nameVariants, normalizeArtistInput } from "./artist-names"

function match(name: string, candidate: string, alias?: string) {
  return matchArtist(name, nameVariants(name, alias), candidate)
}

test("Очистка сохраняет значимые символы, регистр и NFC", () => {
  assert.equal(normalizeArtistInput("   E\u0301lan\u00a0  +  !  "), "Élan + !")
  assert.equal(normalizeArtistInput("🌊".repeat(90)), "🌊".repeat(90))
  for (const raw of ["", "  ", "\u0301", "\u0000A", "B\n", "a\tb", "A\u200bB", "A\u2028B", "A\u202e", "\ud800", "A".repeat(91)]) {
    assert.equal(normalizeArtistInput(raw), "")
    assert.deepEqual(nameVariants(raw), [])
  }
  assert.deepEqual(nameVariants("Valid", "Bad\r"), [])
})

test("Список запросов начинается с имени и альтернативы, ограничен и без повторов", () => {
  assert.deepEqual(nameVariants("  Кино  ", "KINO"), ["Кино", "KINO"])
  assert.deepEqual(nameVariants("Ёлка"), ["Ёлка", "Yolka", "Елка", "Elka"])
  assert.deepEqual(nameVariants(" Ёлка ", "Певица"), ["Ёлка", "Певица", "Yolka", "Елка"])
  assert.deepEqual(nameVariants("  P!nk ", "p!Nk"), ["P!nk"])
  assert.deepEqual(nameVariants("щ".repeat(90)), ["щ".repeat(90)])
  assert.deepEqual(nameVariants("DJ Щука"), ["DJ Щука", "DJ Shchuka"])
})

test("Только полное имя без учёта регистра даёт точное совпадение", () => {
  assert.equal(match("  Кино ", "КИНО"), "exact")
  assert.equal(match("Élan", "e\u0301LAN"), "exact")
  assert.equal(match("Кино", "Кинотеатр"), null)
  assert.equal(match("Кино", "Своё Кино"), null)
  assert.equal(match("Кино", ""), null)
  assert.equal(match("Кино", "Кино\n"), null)
  assert.equal(matchArtist("", ["Кино"], "Кино"), null)
})

test("Транслитерация в обоих направлениях, ё, пробелы, смешанные алфавиты и свой вариант", () => {
  for (const [a, b] of [["Kino", "Кино"], ["Ёлка", "Елка"], ["Ёлка", "Elka"], ["Ёлка", "Yolka"],
    ["Би 2", "БИ2"], ["PARALLAX", "PАRАLLАX"], ["Кино", "КиНo"], ["AC/DC", "AС / DС"]]) {
    assert.equal(match(a, b), "variant", a + " / " + b)
    assert.equal(match(b, a), "variant", b + " / " + a)
  }
  assert.equal(match("Луна", "Moon", "MOON"), "variant")
  assert.equal(match("Луна", "Moon"), null)
  assert.equal(match("Parallax", "Paralax", "Paralax"), "variant")
})

test("Пунктуация и цифры сами по себе не опечатки", () => {
  for (const [a, b] of [["!!!", "!!"], ["P!nk", "Pink"], ["AC/DC", "ACDC"], ["$", "S"],
    ["$Dreamers", "Dreamers"], ["Artist2", "Artist3"], ["Artist1!", "Artist1?"]]) {
    assert.equal(match(a, a), "exact")
    assert.equal(match(a, b), null)
  }
})

test("Опечатки только на достаточно длинных именах", () => {
  for (const name of ["Paralax", "Parallex", "Paralllax", "Paarllax"]) {
    assert.equal(match("Parallax", name), "similar")
  }
  assert.equal(match("Ленинград", "Ленингард"), "similar")
  assert.equal(match("Кино", "Кипо"), null)
  assert.equal(match("Parallax", "Parollix"), null)
  assert.equal(match("ParallaxMusic", "ParalexMusic"), "similar")
  assert.equal(match("ParallaxMusic", "PolarixMusic"), null)
})
