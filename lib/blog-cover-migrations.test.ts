import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import sharp from "sharp"
import archive from "../assets/blog-covers/index.json"

test("071-075 обновляют только штатные пары изображений и сохраняют пользовательские", async t => {
  const db = await PGlite.create()
  t.after(() => db.close())
  await db.exec("CREATE TABLE articles (slug text PRIMARY KEY, hero_image text, og_image text, title text DEFAULT 'Статья')")
  const card = "kak-sozdat-kartochku-artista-v-yandeks-muzyke-i-drugih-servisah"
  const first = "kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah"
  const old = (name: string) => "/api/blog-covers/" + name
  const studio = "/marketing/home-atmospheric/05-stats-studio-monitors.webp"
  const concert = "/marketing/home-atmospheric/03-promotion-concert.webp"
  const musician = "/marketing/home-atmospheric/01-hero-musician.webp"
  for (const [id, slug, hero, og] of [
    ["071_bandlink_cover", "verifikatsiya-v-bandlink", studio, studio],
    ["072_vk_studio_cover", "vk-studiya-dlya-muzykantov", concert, concert],
    ["073_artist_card_cover", card, musician, musician],
    ["073_artist_card_cover", card, old(archive[card].hero), old(archive[card].card)],
    ["074_first_track_cover", first, old(archive[first].hero), old(archive[first].card)],
    ["074_first_track_cover", first, old(archive[first].hero), null],
    ["075_yandex_music_cover", "kak-vylozhit-pesnyu-v-yandeks-muzyku", null, ""],
  ] as const) {
    const sql = await readFile("migrations/" + id + ".sql", "utf8")
    const cover = "/blog/artist-guides/" + slug + ".webp"
    const meta = await sharp("public" + cover).metadata()
    assert.deepEqual([meta.format, meta.width, meta.height], ["webp", 1200, 630])
    for (const [a, b, matches] of [[hero, og, true], ["/custom.webp", og, false], [hero, "/custom.webp", false]] as const) {
      await db.query("INSERT INTO articles (slug, hero_image, og_image) VALUES ($1, $2, $3)", [slug, a, b])
      assert.equal((await db.exec(sql))[0].affectedRows, matches ? 1 : 0, id)
      assert.equal((await db.exec(sql))[0].affectedRows, 0, id)
      assert.deepEqual((await db.query("SELECT * FROM articles")).rows, [
        { slug, hero_image: matches ? cover : a, og_image: matches ? cover : b, title: "Статья" },
      ])
      await db.exec("DELETE FROM articles")
    }
  }
})
