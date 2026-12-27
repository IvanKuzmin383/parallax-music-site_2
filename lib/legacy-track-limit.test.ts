import assert from "node:assert/strict"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { POST as finalizeAlbum } from "../app/api/cabinet/albums/[albumId]/finalize/route"
import { POST as finalizeDraft } from "../app/api/cabinet/upload-drafts/[id]/finalize/route"
import { POST as pay } from "../app/api/cabinet/upload-drafts/[id]/payment/create/route"
import { CABINET_SESSION_COOKIE, createCabinetSession } from "./cabinet-auth"
import { closePool, execute, getPool, queryOne } from "./database"
import { applyMigrations } from "./db"
import { resubmitLegacyTracks, submitNewLegacyTracks } from "./legacy-track-submission"
import { formatMoscowDateString } from "./moscow-time"
import { addWorkingDays, parseLocalDateFromYyyyMmDd, toReleaseDateYyyyMmDd } from "./release-date-validation"
import { getTrackById, getTracksByAlbumId } from "./tracks"
import { createUploadDraft, getUploadDraftById } from "./upload-drafts"

test("Ограничения подписки в старом мастере", async t => {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => { process.env = saved; await closePool(); await db.close() })
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })
  await applyMigrations()
  const owner = { email: "legacy@example.invalid", id: "owner", subscriptionName: "Start" }
  const userId = owner.email
  const head = { cookie: CABINET_SESSION_COOKIE + "=" + createCabinetSession(userId) }
  const request = () => new NextRequest("https://example.invalid/", { method: "POST", headers: head })
  const params = (id: string) => ({ params: Promise.resolve({ id }) })
  const releaseDate = toReleaseDateYyyyMmDd(addWorkingDays(
    parseLocalDateFromYyyyMmDd(formatMoscowDateString(new Date()))!, 20
  ))!
  await execute(`INSERT INTO cabinet_users(id, email, password_hash, created_at, subscription_name,
    subscription_expires_at, kyc_status, first_name, last_name, phone, registration_address, wallet_balance)
    VALUES ('owner',?,'-',NOW(),'Start', NOW() + INTERVAL '30 days','verified','Test','Artist','+79000000000','local',5000)`, [userId])
  await db.exec(`INSERT INTO cabinet_user_artist_subscriptions
    (id, user_id, artist_name, subscription_name, subscription_expires_at, created_at, updated_at)
    VALUES ('a','owner','Artist A','Start',NOW()+INTERVAL '1 year',NOW(),NOW()),
           ('b','owner','Artist B','Medium',NOW()+INTERVAL '1 year',NOW(),NOW()),
           ('c','owner',NULL,'Start',NOW()+INTERVAL '1 year',NOW(),NOW())`)
  const addTrack = (id: string, artist: string, status: string, albumId?: string, n = 0) =>
    execute(`INSERT INTO tracks(id, user_id, track_name, artist_name, genre, status, release_date, album_id, track_order,
      cover_path, audio_path, created_at, updated_at) VALUES (?,?,'Song',?,'Other',?,?,?,?,'','',NOW(),NOW())`,
      [id, userId, artist, status, releaseDate, albumId ?? null, n])
  const freeSlot = async () => (await queryOne("SELECT artist_name FROM cabinet_user_artist_subscriptions WHERE id = 'c'"))?.artist_name
  await addTrack("one", "artist   A", "released")
  await addTrack("two", "Artist A", "on_moderation")
  await addTrack("third", "Artist A", "upload_pending")
  const template = (await getTrackById("one"))!

  await t.test("четвёртый трек заблокирован до списания, отправки и резервирования заказа", async () => {
    const paid = await createUploadDraft({
      userId, kind: "single", status: "collecting", payload: { artistName: "Artist A", releaseDate, requestAiCover: true, addons: {} },
    })
    const free = await createUploadDraft({
      userId, kind: "single", status: "collecting", payload: { artistName: "Artist A", releaseDate, addons: {} },
    })
    for (const response of [await pay(request(), params(paid.id)), await finalizeDraft(request(), params(free.id))]) {
      const result = await response.json()
      assert.equal(response.status, 403, result.error)
      assert.equal(result.code, "TRACK_LIMIT_EXCEEDED")
      assert.equal(result.upgradePlan, "medium")
    }
    const blocked = await submitNewLegacyTracks(owner, free, [template])
    assert.ok(!blocked.ok && "code" in blocked && blocked.code === "TRACK_LIMIT_EXCEEDED")
    assert.equal((await getUploadDraftById(paid.id))?.status, "collecting")
    assert.equal((await getUploadDraftById(free.id))?.status, "collecting")
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM orders"))?.n, 0)
    assert.equal((await queryOne("SELECT wallet_balance FROM cabinet_users WHERE id='owner'"))?.wallet_balance, 5000)
    assert.equal(await freeSlot(), null)
  })

  await t.test("доработка занимает прежнее место, смена артиста проверяет его собственный слот", async () => {
    const edit = (sourceTrackId: string) => createUploadDraft({
      userId, kind: "single", status: "collecting", payload: { sourceTrackId, addons: {}, releaseDate },
    })
    const sourceTrack = (await getTrackById("third"))!
    const corrected = await resubmitLegacyTracks(owner, { sourceTrack, changes: {}, draft: await edit("third") })
    assert.ok(corrected.ok)
    assert.equal(corrected.tracks[0].status, "on_moderation")
    await addTrack("retry", "Artist B", "rejected")
    const retry = (await getTrackById("retry"))!
    const draft = await edit("retry")
    const blocked = await resubmitLegacyTracks(owner, { sourceTrack: retry, changes: { artistName: "Artist A" }, draft })
    assert.ok(!blocked.ok && blocked.status === 403)
    assert.equal((await getTrackById("retry"))?.status, "rejected")
    assert.ok((await resubmitLegacyTracks(owner, { sourceTrack: retry, changes: {}, draft })).ok)
  })

  await t.test("альбом проверяется целиком до привязки свободного слота", async () => {
    const artistName = "Artist C"
    const album = { userId, title: "Test", artistName, labelName: "", coverPath: "" }
    const draft = await createUploadDraft({
      userId, kind: "album", status: "collecting",
      payload: { albumArtistName: artistName, albumTracks: [{}, {}, {}, {}], addons: {}, releaseDate },
    })
    assert.equal((await pay(request(), params(draft.id))).status, 403)
    const result = await submitNewLegacyTracks(owner, draft, Array(4).fill({ ...template, artistName }), album)
    assert.ok(!result.ok && result.status === 403)
    assert.equal(await freeSlot(), null)
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM albums"))?.n, 0)
  })

  await t.test("для альбома с разными исполнителями отказ второму откатывает и первую привязку", async () => {
    const albumId = "album"
    await execute(`INSERT INTO albums(id, user_id, title, artist_name, cover_path, release_date, created_at, updated_at)
      VALUES (?,?,'Album','Artist C','',?,NOW(),NOW())`, [albumId, userId, releaseDate])
    await addTrack("part-1", "Artist C", "upload_pending", albumId, 1)
    await addTrack("part-2", "Artist A", "rejected", albumId, 2)
    const response = await finalizeAlbum(request(), { params: Promise.resolve({ albumId }) })
    const body = await response.json()
    assert.equal(response.status, 403, body.error)
    assert.equal(body.code, "TRACK_LIMIT_EXCEEDED", body.error)
    const input = { albumId, tracks: await getTracksByAlbumId(albumId), draft: null }
    const denied = await resubmitLegacyTracks(owner, input)
    assert.ok(!denied.ok && denied.status === 403)
    assert.equal(await freeSlot(), null)
    assert.equal((await getTrackById("part-1"))?.status, "upload_pending")
    await execute("UPDATE tracks SET status='postponed' WHERE id='two'")
    const accepted = await resubmitLegacyTracks(owner, input)
    assert.ok(accepted.ok && accepted.tracks.every(track => track.status === "on_moderation"))
    assert.equal(await freeSlot(), "Artist C")
  })
})
