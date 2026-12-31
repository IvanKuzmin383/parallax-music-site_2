import assert from "node:assert/strict"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { GET } from "../../app/api/cabinet/releases/[id]/route"
import { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } from "../cabinet-auth"
import { closePool, getPool } from "../database"
import { applyMigrations } from "../db"
import { mapAlbumTracksToRelease } from "./adapters/map-track-to-release"

test("Прямая ссылка на релиз и старые загрузки без списка кабинета", async t => {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create({ extensions: { citext } })
  const token = createCabinetSession("Owner@example.invalid")
  t.after(async () => {
    destroyCabinetSession(token)
    await closePool()
    await db.close()
    process.env = saved
  })
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })
  await applyMigrations()
  await db.exec(`
    INSERT INTO releases(id,user_id,kind,title,status,album_id,created_at,updated_at)
    VALUES ('modern','owner@example.invalid','album','Альбом','released','covered',NOW(),NOW()),
           ('draft','owner@example.invalid','single','Черновик','draft',NULL,NOW(),NOW()),
           ('foreign','other@example.invalid','single','Чужой','released',NULL,NOW(),NOW());
    INSERT INTO albums(id,user_id,title,artist_name,cover_path,created_at,updated_at)
    VALUES ('legacy','owner@example.invalid','Старый альбом','Артист','cover',NOW(),NOW()),
           ('mixed','other@example.invalid','Чужое название','Другой','cover',NOW(),NOW());
    INSERT INTO tracks(id,user_id,album_id,release_id,track_name,artist_name,genre,cover_path,audio_path,
                       track_order,status,created_at,updated_at)
    SELECT id, owner || '@example.invalid', album, rel, id, 'Артист', 'Pop', 'cover', 'audio',
           pos, status, NOW(), NOW()
    FROM (VALUES
      ('modern-song','owner','covered','modern',1,'released'),
      ('modern-other','other','covered','modern',2,'released'),
      ('covered-song','owner','covered',NULL,3,'released'),
      ('second','owner','legacy',NULL,2,'released'),
      ('first','owner','legacy',NULL,1,'on_moderation'),
      ('hidden','owner','legacy',NULL,3,'draft'),
      ('other-song','other','legacy',NULL,4,'released'),
      ('orphan','owner','mixed',NULL,1,'released'),
      ('single','owner',NULL,NULL,1,'released'),
      ('private','owner',NULL,NULL,1,'draft'),
      ('foreign-song','other',NULL,NULL,1,'released')
    ) AS sample(id,owner,album,rel,pos,status);
    UPDATE tracks SET catalog_number = 'hidden-number', isrc = 'hidden-code' WHERE album_id = 'legacy'`)

  const read = async (id: string, suffix = "?detail=1", status = 200) => {
    const request = new NextRequest("https://example.invalid/api/cabinet/releases/" + id + suffix, {
      headers: { cookie: CABINET_SESSION_COOKIE + "=" + token },
    })
    const response = await GET(request, { params: Promise.resolve({ id }) })
    assert.equal(response.status, status, id + suffix)
    if (status === 200) assert.equal(response.headers.get("cache-control"), "private, no-store")
    return response.json()
  }
  const ids = (tracks: { id: string }[]) => tracks.map(track => track.id)
  const modern = await read("modern")
  assert.deepEqual(ids(modern.tracks), ["modern-song"])
  assert.deepEqual(modern.audio, { "modern-song": { state: "unavailable", retainUntil: null } })
  assert.deepEqual(await read("modern", ""), modern)
  assert.equal((await read("draft")).release.status, "draft")

  const legacy = await read("legacy")
  assert.equal(legacy.release, null)
  assert.deepEqual(ids(legacy.tracks), ["first", "second"])
  assert.deepEqual(Object.keys(legacy.audio), ["first", "second"])
  assert.equal(legacy.tracks[0].catalogNumber, undefined)
  assert.equal(legacy.tracks[0].isrc, undefined)
  const view = mapAlbumTracksToRelease("legacy", legacy.tracks, legacy.album)
  assert.equal(view.title, "Старый альбом")
  assert.equal(view.releaseStatus, "on_moderation")
  assert.equal((await read("mixed")).album, null)
  assert.deepEqual(ids((await read("single")).tracks), ["single"])

  for (const id of ["covered", "second", "private", "foreign", "foreign-song"]) {
    await read(id, "?detail=1", 404)
  }
  for (const suffix of ["", "?pricing=1", "?detail=1&pricing=1"]) {
    await read("legacy", suffix, 404)
  }
})
