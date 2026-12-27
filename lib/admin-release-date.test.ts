import test from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { buildTrackReleaseDatePatch, trackToDraft } from "../app/admin26081993/tracks/track-editor-model"
import { PATCH } from "../app/api/admin/tracks/[id]/route"
import { GET as getDetail } from "../app/api/cabinet/releases/[id]/route"
import { GET as getReleases } from "../app/api/cabinet/releases/route"
import { GET as getAlbums } from "../app/api/cabinet/albums/route"
import { GET as getTracks } from "../app/api/cabinet/tracks/route"
import { ADMIN_SESSION_COOKIE, createSession, destroySession } from "./auth"
import { CABINET_SESSION_COOKIE, createCabinetSession } from "./cabinet-auth"
import { loadReleaseLibrary } from "./cabinet/release-library"
import { getAlbumById } from "./albums"
import { applyMigrations } from "./db"
import { closePool, execute, getPool } from "./database"
import { findUserReleaseOccupyingDate, getReleaseById } from "./releases"
import { listReleaseEntityVersions } from "./release-entity-versions"
import { getTrackById } from "./tracks"

test("Дата в админке не сдвигается и не отправляется вместе с посторонними правками", () => {
  assert.deepEqual(buildTrackReleaseDatePatch("2027-02-01T00:00:00Z", "2027-02-01"), {})
  assert.deepEqual(buildTrackReleaseDatePatch(undefined, ""), {})
  assert.deepEqual(buildTrackReleaseDatePatch("2027-02-01", ""), {
    expectedReleaseDate: "2027-02-01", releaseDate: null,
  })
})

test("Перенос даты через админку и чтение в кабинете", async t => {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create({ extensions: { citext } })
  const token = createSession()
  t.after(async () => {
    destroySession(token)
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

  const email = "artist@example.invalid"
  const headers = { cookie: CABINET_SESSION_COOKIE + "=" + createCabinetSession(email) }
  const cabinetRequest = (url: string) => new NextRequest("https://example.invalid" + url, { headers })
  await execute("INSERT INTO cabinet_users(id,email,password_hash,created_at) VALUES ('owner',?,'-',NOW())", [email])
  const routes = new Map<string, (request: NextRequest) => Promise<Response>>([
    ["/api/cabinet/tracks", getTracks], ["/api/cabinet/albums", getAlbums], ["/api/cabinet/releases", getReleases],
  ])
  const library = () => loadReleaseLibrary(email, new AbortController().signal, async input => {
    const url = String(input)
    return routes.get(url)!(cabinetRequest(url))
  })

  async function setup(artist: string, day: string, { album = false, legacy = false } = {}) {
    const id = randomUUID()
    const albumId = album ? randomUUID() : null
    if (albumId) {
      await execute(
        `INSERT INTO albums(id,user_id,title,artist_name,cover_path,release_date,created_at,updated_at)
         VALUES (?,?,'Test',?,'cover',?,NOW(),NOW())`, [albumId, email, artist, day])
    }
    if (!legacy) {
      await execute(
        `INSERT INTO releases(id,user_id,kind,title,artist_name,release_date,status,album_id,created_at,updated_at)
         VALUES (?,?,?,'Test',?,?,'on_moderation',?,NOW(),NOW())`,
        [id, email, album ? "album" : "single", artist, day, albumId])
    }
    const ids = album ? [randomUUID(), randomUUID()] : [randomUUID()]
    for (const [i, trackId] of ids.entries()) {
      await execute(
        `INSERT INTO tracks(id,user_id,album_id,release_id,track_name,artist_name,genre,cover_path,
          audio_path,status,release_date,created_at,updated_at,track_order)
         VALUES (?,?,?,?,'Track',?,'Pop','cover','audio','on_moderation',?,NOW(),NOW(),?)`,
        [trackId, email, albumId, legacy ? null : id, artist, day, i])
    }
    const patch = async (body: object, status = 200) => {
      const request = new NextRequest("https://example.invalid/api/admin/tracks/" + ids[0], {
        method: "PATCH", headers: { cookie: ADMIN_SESSION_COOKIE + "=" + token, "content-type": "application/json" },
        body: JSON.stringify(body),
      })
      const response = await PATCH(request, { params: Promise.resolve({ id: ids[0] }) })
      const data = await response.json()
      assert.equal(response.status, status, data.error)
      return data
    }
    const check = async (date?: string) => {
      const catalog = await library()
      const key = legacy ? albumId ?? ids[0] : id
      const card = catalog.releases.find(item => item.id === key)
      assert.ok(card)
      assert.equal(card.releaseDate, date)
      for (const trackId of ids) {
        const track = await getTrackById(trackId)
        assert.ok(track)
        assert.equal(track.releaseDate, date)
        assert.equal(trackToDraft(track).releaseDate, date ?? "")
      }
      if (albumId) assert.equal((await getAlbumById(albumId))?.releaseDate, date)
      if (!legacy) {
        const response = await getDetail(cabinetRequest("/api/cabinet/releases/" + id), { params: Promise.resolve({ id }) })
        assert.equal(response.status, 200)
        const data = await response.json()
        assert.equal(data.release.releaseDate, date)
        assert.deepEqual(data.tracks.map((track: { releaseDate?: string }) => track.releaseDate), ids.map(() => date))
      }
    }
    return { id, albumId, ids, patch, check }
  }

  await t.test("сингл освобождает прежний день, новый день занимает только этот артист", async () => {
    const old = "2027-02-01"
    const next = "2027-02-03"
    const other = await setup("Other", next)
    const single = await setup("Artist One", old)
    const changed = await single.patch({
      ...buildTrackReleaseDatePatch(old, next), status: "on_moderation", userId: email, albumId: null,
      moderationNote: null, aiAnalysisText: null,
    })
    assert.equal(changed.release.releaseDate, next)
    await single.check(next)
    await other.check(next)
    assert.equal(await findUserReleaseOccupyingDate(email, old, undefined, "Artist One"), null)
    assert.equal((await findUserReleaseOccupyingDate(email, next, undefined, " ARTIST  one "))?.id, single.id)
    const [version] = await listReleaseEntityVersions(single.id)
    assert.equal(version.snapshot.release.releaseDate, next)
    assert.equal(version.snapshot.tracks[0].releaseDate, next)
    await single.patch({ ...buildTrackReleaseDatePatch(old, old), moderationNote: "Без переноса" })
    await single.patch(buildTrackReleaseDatePatch(old, "2027-02-04"), 409)
    await single.patch({ releaseDate: "2027-02-31" }, 400)
    await single.check(next)
  })

  await t.test("занятый день отклоняется без частичного изменения даты, названия и статуса", async () => {
    await setup("Artist Two", "2027-03-03")
    const album = await setup(" artist   TWO ", "2027-03-01", { album: true })
    const response = await album.patch({ releaseDate: "2027-03-03", status: "postponed", trackName: "Other" }, 409)
    assert.match(response.error, /занята/)
    await album.check("2027-03-01")
    assert.equal((await getReleaseById(album.id))?.status, "on_moderation")
    assert.equal((await getTrackById(album.ids[0]))?.trackName, "Track")
    assert.equal((await listReleaseEntityVersions(album.id)).length, 0)
  })

  await t.test("альбом переносится целиком, дату можно снять и назначить снова", async () => {
    const album = await setup("Artist Three", "2027-04-01", { album: true })
    await album.patch({ releaseDate: "2027-04-08", albumId: album.albumId, status: "sent_to_platforms" })
    await album.check("2027-04-08")
    assert.equal((await getReleaseById(album.id))?.status, "sent_to_platforms")
    await album.patch(buildTrackReleaseDatePatch("2027-04-08", ""))
    await album.check()
    assert.equal(await findUserReleaseOccupyingDate(email, "2027-04-08", undefined, "Artist Three"), null)
    await album.patch(buildTrackReleaseDatePatch(null, "2028-02-29"))
    await album.check("2028-02-29")
  })

  await t.test("при сбое второго трека сохраняются старые данные и история", async sub => {
    const album = await setup("Artist Four", "2027-05-04", { album: true })
    const errors = sub.mock.method(console, "error", () => {})
    await db.exec(`CREATE FUNCTION skip_second() RETURNS TRIGGER AS $$ BEGIN RETURN NULL; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER skip_track BEFORE UPDATE ON tracks FOR EACH ROW WHEN (OLD.track_order = 1)
      EXECUTE FUNCTION skip_second()`)
    try {
      await album.patch({ releaseDate: "2027-05-05", status: "postponed" }, 500)
      assert.equal(errors.mock.callCount(), 1)
      await album.check("2027-05-04")
      assert.equal((await getReleaseById(album.id))?.status, "on_moderation")
      assert.equal((await listReleaseEntityVersions(album.id)).length, 0)
    } finally {
      await db.exec("DROP TRIGGER skip_track ON tracks")
    }
    await album.patch({ releaseDate: "2027-05-05" })
    await album.check("2027-05-05")
  })

  await t.test("при неполной привязке трека к релизу дата обновляется по связи с альбомом", async () => {
    const album = await setup("Artist Five", "2027-07-12", { album: true })
    await execute("UPDATE tracks SET release_id = NULL WHERE id = ?", [album.ids[0]])
    await album.patch({ releaseDate: "2027-07-14" })
    assert.equal((await getReleaseById(album.id))?.releaseDate, "2027-07-14")
    assert.equal((await getAlbumById(album.albumId!))?.releaseDate, "2027-07-14")
    for (const id of album.ids) assert.equal((await getTrackById(id))?.releaseDate, "2027-07-14")
  })

  await t.test("неоднозначная связь с альбомом не переносит дату чужих треков", async () => {
    const album = await setup("Artist Six", "2027-08-02", { album: true })
    await execute("UPDATE tracks SET user_id = 'someone@example.invalid' WHERE id = ?", [album.ids[1]])
    await album.patch({ releaseDate: "2027-08-05" }, 409)
    assert.equal((await getReleaseById(album.id))?.releaseDate, "2027-08-02")
    assert.equal((await getAlbumById(album.albumId!))?.releaseDate, "2027-08-02")
    for (const id of album.ids) assert.equal((await getTrackById(id))?.releaseDate, "2027-08-02")
  })

  await t.test("старый сингл и альбом без отдельной карточки релиза", async () => {
    for (const album of [false, true]) {
      const item = await setup("Legacy " + album, "2027-06-01", { legacy: true, album })
      await item.patch({ releaseDate: "2027-06-02" })
      await item.check("2027-06-02")
      await item.patch({ releaseDate: "" })
      await item.check()
    }
  })
})
