import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { enrichArticle, publicArticleModified } from "./article-enrichment"
import { ARTIST_ACCOUNTS, ARTIST_ACCESS_SLUG, artistAccessHref } from "./artist-access"

test("CMS text and editorial links survive enrichment without duplicate sections", () => {
  const slug = "kak-smenit-distribyutora-i-sohranit-proslushivaniya-i-isrc"
  const input = "Свой текст и [ссылка](/pricing).\n\n## Резюме\n\nЗаключение редактора"
  const body = enrichArticle(slug, input)
  assert.ok(body.startsWith("Свой текст и [ссылка](/pricing)."))
  assert.ok(body.endsWith("## Резюме\n\nЗаключение редактора"))
  assert.ok(body.includes("/distribution#release-cost"))
  assert.equal(enrichArticle(slug, body), body)
  assert.equal(enrichArticle("другой-материал", input), input)
})

test("all six links to the analyzer appear before the recommended articles", () => {
  for (const slug of ["kak-sdelat-mastering-treka", "skolko-lufs-dlya-striminga", "kak-opredelit-bpm-treka",
    "kak-izmenit-tonalnost-pesni", "kak-sdelat-snippet-treka", "kak-skachat-pesnyu-iz-suno"]) {
    const body = enrichArticle(slug, "Введение\n\n## Читайте также\n\nСсылки")
    const index = body.indexOf("/tools/track-analysis")
    assert.ok(index > 0 && index < body.indexOf("## Читайте также"), slug)
    assert.equal(enrichArticle(slug, body), body)
  }
})

test("lyrics links describe the supported platforms and lead artists to the VK profile tools", () => {
  const yandex = enrichArticle("kak-vylozhit-pesnyu-v-yandeks-muzyku", "")
  assert.match(yandex, /\/features\/lyrics-sync\) доступна только для VK Музыки и Apple Music/)
  assert.ok(yandex.includes("/blog/verifikatsiya-v-bandlink"))
  const slug = "kak-zagruzit-pesnyu-v-vk"
  const vk = enrichArticle(slug, "Введение\n\n## Читайте также\n\nСсылки")
  for (const path of ["https://vk.com/studio", "/blog/vk-studiya-dlya-muzykantov", "/tools/artist-photo", "/tools/lrc-editor", "/features/lyrics-sync"]) {
    assert.ok(vk.includes(path) && vk.indexOf(path) < vk.indexOf("## Читайте также"), path)
  }
  assert.equal(enrichArticle(slug, vk), vk)
  const updatedAt = "2026-12-29T01:00:00Z"
  assert.equal(publicArticleModified({ slug, updatedAt }), updatedAt)
})

test("the published artist guide has a unique section for every release shortcut", () => {
  const sql = readFileSync("migrations/069_artist_access.sql", "utf8")
  const overview = sql.split("$guide$")[1]
  assert.equal(enrichArticle(ARTIST_ACCESS_SLUG, overview), overview)
  assert.ok(sql.includes("'" + ARTIST_ACCESS_SLUG + "'"))
  for (const { name, anchor } of ARTIST_ACCOUNTS) {
    assert.equal(overview.split("\n").filter(line => line.startsWith("## " + name)).length, 1, name)
    assert.equal(artistAccessHref(anchor), "/blog/" + ARTIST_ACCESS_SLUG + "#" + anchor)
  }
  for (const slug of ["kak-zagruzit-pesnyu-v-vk", "vk-studiya-dlya-muzykantov", "verifikatsiya-v-bandlink"]) {
    assert.ok(overview.includes("/blog/" + slug))
  }
})

test("the Yandex playlists guide links the pitching template and a campaign report", () => {
  const body = enrichArticle("kak-popast-v-pleylisty-yandex-muzyki", "")
  assert.ok(body.includes("/blog/kak_popast_v_plejlisty"))
  assert.ok(body.includes("/cases/where-mountains-dream"))
})

test("new guides can be reached from related instructions without repeating the links", () => {
  for (const [slug, guide] of [
    ["kak-dobavit-tekst-pesni", "lyric-video"],
    ["razmer-oblozhki-treka", "prompt-dlya-oblozhki"],
    ["kak-napisat-press-reliz-pesni", "demo-na-leibl"],
  ]) {
    const body = enrichArticle(slug, "Инструкция")
    assert.ok(body.includes("](/blog/" + guide + ")"))
    assert.equal(enrichArticle(slug, body), body)
  }
})

test("the initial 059 import keeps 14 drafts private and gives every article its own cover", () => {
  const sql = readFileSync("migrations/059_artist_guides_and_drafts.sql", "utf8")
  const rows = [...sql.matchAll(/'\/blog\/artist-guides\/([\w-]+)\.webp',\s*'(\/blog\/artist-guides\/[\w-]+\.webp)',\s*(TRUE|FALSE),\s*([^,]+),[^$]+\$article\$([\s\S]*?)\$article\$/g)]
  assert.equal(rows.length, 24)
  assert.equal(rows.filter(row => row[3] === "TRUE").length, 10)
  const drafts = rows.filter(row => row[3] === "FALSE")
  assert.equal(new Set(rows.map(row => row[1])).size, 24)
  for (const [, slug, cover, published, date, content] of rows) {
    assert.equal(cover, "/blog/artist-guides/" + slug + ".webp")
    assert.equal(readFileSync("public" + cover).toString("ascii", 8, 12), "WEBP")
    assert.ok(content.includes("## ") && !/^# /m.test(content), slug)
    if (published === "FALSE") assert.equal(date, "NULL")
    else for (const draft of drafts) assert.ok(!content.includes("/blog/" + draft[1] + ")"), slug)
  }
  assert.ok(sql.trimEnd().endsWith("ON CONFLICT (slug) DO NOTHING;"))
})

test("the editorial release covers the 14 original drafts and keeps five established URLs distinct", () => {
  const first = readFileSync("migrations/059_artist_guides_and_drafts.sql", "utf8")
  const drafts = [...first.matchAll(/'\/blog\/artist-guides\/([\w-]+)\.webp',\s*FALSE,/g)].map(row => row[1])
  const sql = readFileSync("migrations/065_publish_artist_guides.sql", "utf8").replaceAll("\r", "")
  const rows = [...sql.matchAll(/\(\n    '([\w-]+)', (NULL|'[\da-f-]+'), '[\da-f]{32}', (?:NULL|\d+),\n([^$]*)\$article\$([\s\S]*?)\$article\$/g)]
  assert.equal(rows.length, 19)
  assert.deepEqual(rows.filter(row => row[2] !== "NULL").map(row => row[1]).sort(), drafts.sort())
  const body = new Map(rows.map(row => [row[1], row[4]]))
  assert.equal(body.size, 19)
  for (const [slug, content] of body) {
    assert.ok(!/^# /m.test(content) && content.includes("## "), slug)
    assert.equal(enrichArticle(slug, content), content, slug)
  }
  const move = "kak-smenit-distribyutora-i-sohranit-proslushivaniya-i-isrc"
  const check = "kak-perenesti-reliz-k-drugomu-distribyutoru-i-sohranit-statistiku"
  const pitch = "kak-popast-v-pleylisty-yandex-muzyki"
  const template = "kak_popast_v_plejlisty"
  for (const [slug, targets] of Object.entries({
    [move]: ["/distribution#release-cost", "/blog/" + check],
    [check]: ["/blog/" + move, "Пример обращения в поддержку"],
    [pitch]: ["/blog/" + template, "/promotion/yandex-playlists", "Будущий релиз"],
    [template]: ["/blog/" + pitch, "Шаблон письма куратору"],
    "skolko-lufs-dlya-striminga": ["/tools/track-analysis", "/blog/kak-sravnit-trek-s-referensom"],
  })) {
    for (const target of targets) assert.ok(body.get(slug)?.includes(target), slug + " " + target)
  }
})
