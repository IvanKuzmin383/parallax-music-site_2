import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import test, { type TestContext } from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { renderToStaticMarkup } from "react-dom/server"
import { PATCH as patchAdmin } from "../app/api/admin/tracks/[id]/route"
import { PATCH as patchCabinet } from "../app/api/cabinet/smartlink/[id]/route"
import { GET as getCover } from "../app/api/smartlink/[slug]/cover/route"
import { GET as getAudio } from "../app/api/smartlink/[slug]/audio/route"
import { POST as postEvent } from "../app/api/smartlink/[slug]/event/route"
import { GET } from "../app/api/smartlink/[slug]/route"
import getImage from "../app/s/[slug]/opengraph-image"
import SmartlinkPage from "../app/s/[slug]/page"
import { ADMIN_SESSION_COOKIE, createSession, destroySession } from "./auth"
import { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } from "./cabinet-auth"
import { isAnySmartlinkSlugTaken, updateSmartlink } from "./cabinet-smartlinks"
import { closePool, getPool } from "./database"
import { getPublicSmartlink } from "./smartlink"
import { getSmartlinkPublicOrigin, smartlinkPublicUrl, usesDedicatedSmartlinkHost } from "./smartlink-public-origin"
import { generateUniqueSmartlinkSlug } from "./smartlink-slug"

const context = (slug: string) => ({ params: Promise.resolve({ slug }) })
test("production-сборка стейджа не отправляет ссылки и обложки на рабочий короткий домен", () => {
  const saved = process.env
  try {
    process.env = { NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: "https://radioy.ru/" }
    assert.equal(usesDedicatedSmartlinkHost(), false)
    assert.equal(smartlinkPublicUrl("album01"), "https://radioy.ru/s/album01")
    process.env.SMARTLINK_PUBLIC_ORIGIN = "https://short.example.invalid"
    assert.equal(getSmartlinkPublicOrigin(), "https://radioy.ru")
    process.env.NEXT_PUBLIC_SITE_URL = "https://other.example.invalid"
    assert.equal(smartlinkPublicUrl("album01"), "https://short.example.invalid/album01")
  } finally {
    process.env = saved
  }
})

const api = (slug: string) => GET(new NextRequest("https://example.invalid/api/smartlink/" + slug), context(slug))

async function fixture(t: TestContext, legacy: boolean) {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    await db.close()
    process.env = saved
  })
  const run = (sql: string, values: unknown[] = []) => db.query(sql, values)
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  for (const migration of ["001_initial_schema", "003_releases", "032_smartlink_theme", "034_smartlinks_standalone",
    "043_smartlink_events", "044_smartlink_events_city"]) {
    await db.exec(await readFile(`migrations/${migration}.sql`, "utf8"))
  }
  await db.exec(`
    INSERT INTO albums (id,user_id,title,artist_name,cover_path,created_at,updated_at)
    VALUES ('a','Owner','Album','Album Artist','album.jpg',NOW(),NOW());
    INSERT INTO tracks (id,user_id,album_id,track_name,artist_name,genre,cover_path,audio_path,status,
                        smartlink_slug,platform_links,created_at,updated_at)
    VALUES ('t','owner','a','Track','Artist','rock','track.jpg','track.wav','released',
            'New_Track','{"spotify":"https://example.invalid/track"}',NOW(),NOW());
    INSERT INTO smartlinks (id,user_id,slug,title,cover_path,status)
    VALUES ('s','other','New_Link','Standalone','standalone.jpg','active');
  `)
  if (legacy) {
    // Уже применена 013 из main. Новые адреса треков появились после неё.
    await db.exec(`
      ALTER TABLE albums ADD COLUMN smartlink_slug TEXT, ADD COLUMN platform_links TEXT;
      CREATE UNIQUE INDEX idx_albums_smartlink_slug ON albums (smartlink_slug) WHERE smartlink_slug IS NOT NULL;
      UPDATE albums SET smartlink_slug = 'Old_Album', platform_links = '{"vk":"https://example.invalid/album"}';
    `)
  }
  await db.exec(await readFile("migrations/081_legacy_album_smartlinks.sql", "utf8"))
  return db
}

test("081 на чистой схеме оставляет ссылки на треке и не создаёт альбомный адрес", async t => {
  const db = await fixture(t, false)
  const albums = await db.query("SELECT smartlink_slug, platform_links FROM albums")
  assert.deepEqual(albums.rows, [{ smartlink_slug: null, platform_links: null }])
  assert.equal((await getPublicSmartlink("New_Track"))?.source, "track")
  assert.equal((await getPublicSmartlink("new_link"))?.source, "standalone")
  assert.equal((await api("Old_Album")).status, 404)

  // Занимаем первый случайный кандидат прямо перед проверкой в транзакции.
  const client = await getPool().connect()
  let first: unknown
  t.mock.method(client, "query", async (sql: string, values: unknown[]) => {
    if (!first) {
      first = values[0]
      await db.query("UPDATE albums SET smartlink_slug = $1", [first])
    }
    return db.query(sql, values)
  })
  const generated = await generateUniqueSmartlinkSlug(client)
  assert.ok(first)
  assert.notEqual(generated, first)
  assert.equal(await isAnySmartlinkSlugTaken(generated), false)
})

test("081 после 013 из main сохраняет старый адрес и новые смартлинки", async t => {
  const db = await fixture(t, true)
  const slug = "Old_Album"
  const dir = await mkdtemp(path.join(process.cwd(), "_tmp_smartlink_"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cover = path.join(dir, "cover.svg")
  await writeFile(cover, '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32"/></svg>')
  await db.query("UPDATE albums SET cover_path = $1", [cover])

  await t.test("страница, JSON и обложка используют данные альбома без аудио трека", async () => {
    const response = await api(slug)
    assert.equal(response.status, 200)
    const data = await response.json()
    assert.equal(data.kind, "album")
    assert.equal(data.source, "album")
    assert.equal(data.title, "Album")
    assert.equal(data.trackName, data.title)
    assert.equal(data.artistName, "Album Artist")
    assert.deepEqual(data.links, { vk: "https://example.invalid/album" })
    assert.match(data.coverUrl, /\/s\/Old_Album\/opengraph-image$/)
    const html = renderToStaticMarkup(await SmartlinkPage(context(slug)))
    assert.match(html, /Album Artist/)
    assert.match(html, /href="https:\/\/example.invalid\/album"/)
    assert.doesNotMatch(html, /track\.wav|example\.invalid\/track/)
    const image = await getImage(context(slug))
    assert.equal(image.status, 200)
    assert.equal(image.headers.get("content-type"), "image/jpeg")
    assert.equal((await getAudio(new NextRequest("https://example.invalid"), context(slug))).status, 404)
    assert.equal((await api(slug.toLowerCase())).status, 404)
    const track = await getPublicSmartlink("New_Track")
    assert.equal(track?.source, "track")
    assert.equal(track?.platformLinks.spotify, "https://example.invalid/track")
  })

  await t.test("только стейдж подставляет знак для альбома без файла, оригинал сразу имеет приоритет", async () => {
    await db.query("UPDATE albums SET cover_path = $1", [path.join(dir, "missing.jpg")])
    assert.equal((await getImage(context(slug))).status, 404)
    process.env.NEXT_PUBLIC_SITE_URL = "https://radioy.ru"
    try {
      for (const result of [await getImage(context(slug)), await getCover(new NextRequest("https://example.invalid"), context(slug))]) {
        assert.equal(result.status, 200)
        assert.equal(result.headers.get("cache-control"), "no-store")
        assert.equal(result.headers.get("x-smartlink-artwork"), "placeholder")
        assert.ok((await result.arrayBuffer()).byteLength > 100)
      }
      assert.equal((await getImage(context("New_Track"))).status, 404)
      assert.equal((await getImage(context("NotFound"))).status, 404)
      await db.query("UPDATE albums SET cover_path = $1", [cover])
      const original = await getImage(context(slug))
      assert.equal(original.status, 200)
      assert.equal(original.headers.has("x-smartlink-artwork"), false)
    } finally {
      delete process.env.NEXT_PUBLIC_SITE_URL
    }
  })

  await t.test("события исторического адреса не попадают в аналитику треков", async () => {
    for (const key of [slug, "New_Track"]) {
      const request = new NextRequest("https://example.invalid", { method: "POST", body: '{"type":"view"}' })
      await postEvent(request, context(key))
    }
    const events = await db.query("SELECT smartlink_key, slug FROM smartlink_events")
    assert.deepEqual(events.rows, [{ smartlink_key: "tr:t", slug: "New_Track" }])
  })

  await t.test("старый адрес зарезервирован, в том числе в другом регистре", async () => {
    assert.equal(await isAnySmartlinkSlugTaken(slug), true)
    assert.equal(await isAnySmartlinkSlugTaken(" old_album ", { excludeTrackId: "t" }), true)
    assert.equal(await isAnySmartlinkSlugTaken("New_Track", { excludeTrackId: "t" }), false)
    assert.equal(await isAnySmartlinkSlugTaken("New_Link", { excludeSmartlinkId: "s" }), false)
    await assert.rejects(updateSmartlink("s", { slug: "old_album" }), /slug_taken/)
  })

  await t.test("кабинет и админка отклоняют попытку присвоить треку адрес альбома", async sub => {
    const admin = createSession()
    const cabinet = createCabinetSession("owner")
    sub.after(() => {
      destroySession(admin)
      destroyCabinetSession(cabinet)
    })
    const request = (cookie: string) => new NextRequest("https://example.invalid", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ smartlinkSlug: "old_album" }),
    })
    const target = { params: Promise.resolve({ id: "t" }) }
    assert.equal((await patchAdmin(request(ADMIN_SESSION_COOKIE + "=" + admin), target)).status, 409)
    assert.equal((await patchCabinet(request(CABINET_SESSION_COOKIE + "=" + cabinet), target)).status, 409)
    assert.equal((await getPublicSmartlink("New_Track"))?.source, "track")
  })

  await t.test("при коллизии остаются доступными активный standalone и публичный трек", async () => {
    await db.exec("UPDATE albums SET smartlink_slug = 'New_Track'")
    assert.equal((await getPublicSmartlink("New_Track"))?.source, "track")
    await db.exec("UPDATE smartlinks SET slug = 'new_track'")
    assert.equal((await getPublicSmartlink("New_Track"))?.source, "standalone")
    await db.exec("UPDATE albums SET smartlink_slug = 'Old_Album'; UPDATE smartlinks SET slug = 'New_Link'")
  })

  await t.test("без обложки или своего выпущенного трека альбом закрыт, даже с промо", async () => {
    await db.exec("UPDATE albums SET cover_path = '  '")
    assert.equal((await api(slug)).status, 404)
    await db.exec("UPDATE albums SET cover_path = 'album.jpg'; UPDATE tracks SET user_id = 'other'")
    assert.equal((await api(slug)).status, 404)
    await db.exec("UPDATE tracks SET user_id = 'owner', status = 'on_moderation', smartlink_public = true")
    assert.equal((await api(slug)).status, 404)
    assert.equal((await getPublicSmartlink("New_Track"))?.source, "track")
    assert.equal(await isAnySmartlinkSlugTaken(slug), true)
  })
})
