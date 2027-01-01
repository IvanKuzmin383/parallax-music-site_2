import assert from "node:assert/strict"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { GET, PATCH } from "../app/api/admin/dmb/singles/route"
import { ADMIN_SESSION_COOKIE, createSession, destroySession } from "./auth"
import { applyMigrations } from "./db"
import { closePool, getPool } from "./database"

test("ДМБ v2 - синглы, контроль версии и защита артикула", async t => {
  const env = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create({ extensions: { citext } })
  const token = createSession()
  t.after(async () => {
    destroySession(token)
    process.env = env
    await closePool()
    await db.close()
  })
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  await applyMigrations()
  const url = "https://example.invalid/api/admin/dmb/singles"
  const headers = { cookie: ADMIN_SESSION_COOKIE + "=" + token, "content-type": "application/json" }
  const read = (suffix = "") => GET(new NextRequest(url + suffix, { headers }))
  const write = (body: unknown) => PATCH(new NextRequest(url, { headers, method: "PATCH", body: JSON.stringify(body) }))
  assert.equal((await GET(new NextRequest(url))).status, 401)
  assert.equal((await PATCH(new NextRequest(url, { method: "PATCH" }))).status, 401)
  assert.equal((await read("?offset=-1")).status, 400)
  await db.exec(`
    INSERT INTO releases(id,user_id,kind,title,status,cover_created_with_ai,created_at,updated_at)
    SELECT id,'user',kind,'Single',status,'partial',now(),now() FROM (VALUES
      ('ok','single','on_moderation'),('album','album','on_moderation'),
      ('draft','single','draft'),('multi','single','on_moderation')) x(id,kind,status);
    INSERT INTO tracks(id,user_id,release_id,track_name,track_version,artist_name,genre,cover_path,audio_path,
      has_explicit_language,lyrics_language,ai_labeling_json,created_at,updated_at,status)
    SELECT id,'user',rid,'Track','Remix','Artist','Pop','/secret/cover','/secret/audio',
      TRUE,'English','{"mode":"human"}',now(),now(),status FROM (VALUES
      ('one','ok','on_moderation'),('two','album','on_moderation'),('three','draft','on_moderation'),
      ('four','multi','on_moderation'),('five','multi','draft'),('six',NULL,'on_moderation'),
      ('seven',NULL,'released')) x(id,rid,status);
    UPDATE tracks SET catalog_number='PRLXM000001' WHERE id='seven';
  `)
  const response = await read()
  assert.match(response.headers.get("cache-control")!, /no-store/)
  const { tracks } = await response.json()
  assert.deepEqual(tracks.map((item: { id: string }) => item.id), ["one", "six"])
  const first = tracks[0]
  assert.equal(first.trackVersion, "Remix")
  assert.equal(first.hasExplicitLanguage, true)
  assert.equal(first.lyricsLanguage, "English")
  assert.equal(first.aiLabeling.mode, "human")
  assert.equal(first.coverCreatedWithAi, "partial")
  assert.equal(tracks[1].coverCreatedWithAi, null)
  assert.equal(JSON.stringify(tracks).includes("/secret/"), false)
  assert.equal("userId" in first, false)
  assert.equal((await read("?id=two")).status, 404)
  const request = { id: first.id, revision: first.revision, catalogNumber: "PRLXM000002" }
  assert.equal((await write({ ...request, status: "released" })).status, 400)
  assert.equal((await write({ ...request, catalogNumber: "PRLXM000001" })).status, 409)
  await db.exec("UPDATE releases SET cover_created_with_ai='no' WHERE id='ok'")
  assert.equal((await write(request)).status, 409)
  request.revision = (await (await read("?id=one")).json()).track.revision
  assert.equal((await write(request)).status, 200)
  assert.equal((await write(request)).status, 200)
  assert.equal((await write({ ...request, catalogNumber: "PRLXM000003" })).status, 409)
  const current = (await (await read("?id=one")).json()).track
  assert.equal(current.catalogNumber, request.catalogNumber)
  assert.equal(current.status, "on_moderation")
  assert.equal(current.coverCreatedWithAi, "no")
})
