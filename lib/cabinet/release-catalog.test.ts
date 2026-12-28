import assert from "node:assert/strict"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { GET } from "../../app/api/cabinet/releases/route"
import { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } from "../cabinet-auth"
import { closePool, getPool } from "../database"
import { applyMigrations } from "../db"
import { catalogUrl, loadCatalogPage, loadReleaseLibrary, type CatalogOptions } from "./release-library"
import { releaseDetailHref } from "./release-presenters"

test("Каталог кабинета с более чем 100 релизами", async t => {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create({ extensions: { citext } })
  const owner = "Owner@example.invalid"
  const token = createCabinetSession(owner)
  t.after(async () => {
    destroyCabinetSession(token)
    await closePool()
    await db.close()
    process.env = saved
  })
  let queries = 0
  const run = async (sql: string, values: unknown[] = []) => {
    queries++
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })
  await applyMigrations()
  const origin = "https://example.invalid"
  const signal = new AbortController().signal
  const request: typeof fetch = async input => {
    queries = 0
    const response = await GET(new NextRequest(origin + String(input), {
      headers: { cookie: CABINET_SESSION_COOKIE + "=" + token },
    }))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get("cache-control"), "private, no-store")
    assert.equal(queries, 1)
    return response
  }
  const read = (options: CatalogOptions = {}) => loadCatalogPage(owner, catalogUrl(options), signal, request)
  const guest = await GET(new NextRequest(origin + catalogUrl({})))
  assert.equal(guest.status, 401)
  const empty = await read({ page: 9 })
  assert.deepEqual([empty.total, empty.page, empty.pageCount, empty.releases.length], [0, 1, 1, 0])

  await db.exec(`
    INSERT INTO releases(id,user_id,kind,title,artist_name,release_date,status,created_at,updated_at)
      SELECT 'song-' || lpad(i::text,3,'0'), 'owner@example.invalid','single','Одинаковое название',
        CASE WHEN i % 2 = 0 THEN 'ДВА   СЛОВА' ELSE 'Два слова' END, '2027-01-02',
        CASE WHEN i = 1 THEN 'approved_by_platforms' WHEN i = 2 THEN 'sent_to_platforms' ELSE 'released' END,
        NOW(), NOW() FROM generate_series(1, 101) i;
    INSERT INTO releases(id,user_id,kind,title,artist_name,status,wizard_step,album_id,created_at,updated_at)
    VALUES ('draft','owner@example.invalid','single','Ёлка %_','Второй','draft',4,NULL,'2021-01-01','2021-01-01'),
      ('album','owner@example.invalid','album','Ноты','Второй','on_moderation',6,'linked','2022-01-01','2022-01-01'),
      ('private','other@example.invalid','album','Чужая карточка','Чужой','draft',1,NULL,NOW(),NOW());
    INSERT INTO albums(id,user_id,title,artist_name,cover_path,created_at,updated_at)
      VALUES ('old','owner@example.invalid','Классика','Второй','cover',NOW(),NOW());
    INSERT INTO tracks(id,user_id,album_id,release_id,track_name,artist_name,genre,cover_path,audio_path,
      track_order,status,upc,lyrics_text,isrc,created_at,updated_at)
    SELECT id, usr || '@example.invalid', album, rel, title, 'Второй','Pop','cover','private.wav',
      pos, status, upc, 'Закрытый текст', 'PRIVATE_CODE', '2024-01-01', '2024-01-01'
    FROM (VALUES
      ('first','owner','linked','album','Припев',1,'on_moderation','12345678'),
      ('second','owner','linked','album','Искорка',2,'on_moderation',NULL),
      ('covered','owner','linked',NULL,'Скрытый',3,'released',NULL),
      ('foreign','other','linked','album','Чужой трек',4,'released',NULL),
      ('legacy-2','owner','old',NULL,'Радуга',2,'rejected',NULL),
      ('legacy-1','owner','old',NULL,'Поле',1,'released',NULL),
      ('legacy-3','owner','old',NULL,'Скрытый черновик',3,'draft',NULL),
      ('solo','owner',NULL,NULL,'Сингл',1,'released',NULL),
      ('hidden','owner',NULL,NULL,'Скрытый сингл',1,'draft',NULL)
    ) AS sample(id,usr,album,rel,title,pos,status,upc)`)

  await t.test("Уже открытые вкладки получают прежний формат только для своего аккаунта", async () => {
    const path = "/api/cabinet/releases"
    assert.equal((await GET(new NextRequest(origin + path))).status, 401)
    const { releases } = await (await request(path)).json()
    assert.equal(releases.length, 100)
    for (const row of releases) assert.equal(row.userId.toLowerCase(), owner.toLowerCase())
    assert.equal(catalogUrl({}), path + "?view=catalog")
  })

  await t.test("50/50/5, стабильные даты, те же итоги на каждой странице", async () => {
    const pages = [await read(), await read({ page: 2 }), await read({ page: 3 })]
    assert.deepEqual(pages.map(page => page.releases.length), [50, 50, 5])
    assert.equal(new Set(pages.flatMap(page => page.releases.map(r => r.id))).size, 105)
    for (const page of pages) {
      assert.deepEqual([page.catalogTotal, page.total, page.pageCount], [105, 105, 3])
      assert.deepEqual(page.artistCounts.map(a => a.count).sort((a,b) => a - b), [4, 101])
      assert.deepEqual(page.counts, { all: 105, draft: 1, on_platforms: 2, released: 100,
        on_moderation: 1, rejected: 1, upload_pending: 0, awaiting_payment: 0 })
      assert.doesNotMatch(JSON.stringify(page), /private\.wav|Закрытый|Чуж|PRIVATE_CODE|Скрытый/)
    }
    assert.equal(pages[2].releases.at(-1)?.id, "draft")
    assert.deepEqual((await read({ page: 2 })).releases, pages[1].releases)
    assert.equal((await read({ sort: "oldest" })).releases[0].id, "draft")
    assert.equal((await read({ sort: "title" })).total, 105)
  })
  await t.test("поиск в старых черновиках, треках, UPC и статусах, включая поиск в шапке", async () => {
    for (const query of ["вТОРОЙ ёл", "%_", "черновик"]) {
      const match = await read({ query })
      assert.equal(match.total, 1)
      assert.equal(match.counts.all, 105)
      assert.deepEqual(match.filteredArtistCounts, [{ name: "Второй", count: 1 }])
      assert.equal(releaseDetailHref(match.releases[0]), "/cabinet/upload/draft?step=4")
    }
    for (const query of ["ИСКОРКА ноты", "12345678"]) {
      const match = await read({ query })
      assert.equal(match.total, 1)
      assert.equal(match.releases[0].id, "album")
      assert.deepEqual(match.releases[0].tracks?.map(track => track.id), ["first", "second"])
    }
    const legacy = await read({ query: "радуга" })
    assert.deepEqual(legacy.releases.map(r => [r.id, r.title, r.trackCount, r.status]), [["old", "Классика", 2, "Отклонён"]])
    for (const query of ["чуж", "скрытый", "PRIVATE_CODE", "Закрытый"]) {
      assert.equal((await read({ query })).total, 0)
    }
    const hits = await read({ suggestions: true, query: "Одинаковое" })
    assert.equal(hits.total, 101)
    assert.equal(hits.releases.length, 8)
    assert.equal(hits.releases[0].tracks, undefined)
    assert.equal((await read({ suggestions: true, query: "ёлка" })).releases[0].id, "draft")
  })
  await t.test("фильтры и отдельные данные проектов, мастера и календаря", async () => {
    const artist = await read({ artists: [" два  Слова "], filter: "on_platforms", page: 9 })
    assert.deepEqual([artist.page, artist.total, artist.counts.all, artist.catalogTotal], [1, 2, 101, 105])
    const both = await read({ artists: ["Второй", "два слова"], filter: "draft" })
    assert.equal(both.counts.all, 105)
    assert.equal(both.releases[0].id, "draft")
    const projects = await loadReleaseLibrary(owner, signal, request)
    assert.equal(projects.catalogTotal, 105)
    assert.deepEqual(projects.releases, [])
    const index = await loadReleaseLibrary(owner, signal, request, { index: true })
    assert.equal(index.releases.length, 105)
    assert.equal(index.releases.find(r => r.id === "draft")?.wizardStep, 4)
    assert.equal(index.releases.find(r => r.id === "album")?.tracks, undefined)
    assert.equal(index.releases.find(r => r.id === "old")?.releaseStatus, "rejected")
  })
  await t.test("после удаления пустая последняя страница заменяется предыдущей", async () => {
    await db.exec("DELETE FROM releases WHERE id IN ('song-001','song-002','song-003','song-004','song-005')")
    const last = await read({ page: 3 })
    assert.deepEqual([last.page, last.pageCount, last.total, last.counts.all, last.releases.length], [2, 2, 100, 100, 50])
  })
})
