import assert from "node:assert/strict"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { POST as finalizeAlbum } from "../app/api/cabinet/albums/[albumId]/finalize/route"
import { POST as edit } from "../app/api/cabinet/tracks/[trackId]/edit-draft/route"
import { POST as pay } from "../app/api/cabinet/upload-drafts/[id]/payment/create/route"
import { CABINET_SESSION_COOKIE, createCabinetSession } from "./cabinet-auth"
import { closePool, execute, getPool, queryOne } from "./database"
import { applyMigrations } from "./db"
import { getLegacyDraftPricing, reserveLegacyDraftPayment } from "./legacy-draft-pricing"
import { formatMoscowDateString } from "./moscow-time"
import { createOrder, updateOrderStatus } from "./orders"
import { getEarliestAvailableReleaseDate } from "./release-date-tiers"
import { addWorkingDays, parseLocalDateFromYyyyMmDd, toReleaseDateYyyyMmDd } from "./release-date-validation"
import { finalizeUploadDraftCore } from "./upload-draft-finalize"
import { getTrackById } from "./tracks"
import { getPaidBundleAddonItemsForTrack } from "./track-ordered-upload-addons"
import { createUploadDraft, getUploadDraftById } from "./upload-drafts"

test("Доработка через старый мастер", async t => {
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

  const email = "artist@example.invalid"
  const request = () => new NextRequest("https://example.invalid/", {
    method: "POST", headers: { cookie: CABINET_SESSION_COOKIE + "=" + createCabinetSession(email) },
  })
  const first = getEarliestAvailableReleaseDate(parseLocalDateFromYyyyMmDd(formatMoscowDateString(new Date()))!)
  const releaseDate = toReleaseDateYyyyMmDd(first)!
  await execute("INSERT INTO cabinet_users(id, email, password_hash, created_at) VALUES ('owner',?,'-',NOW())", [email])
  await execute(`INSERT INTO tracks(id, user_id, track_name, artist_name, genre, cover_path, audio_path, status,
    release_date, created_at, updated_at) VALUES ('song',?,'Song','Artist','Other','','','upload_pending',?,NOW(),NOW())`,
    [email, releaseDate])
  const payload = { sourceTrackId: "song", releaseDate, addons: {} }
  const draft = await createUploadDraft({ userId: email, kind: "single", status: "collecting", payload })
  const payment = () => pay(request(), { params: Promise.resolve({ id: draft.id }) })

  await t.test("сохраняем дату, но не оплачиваем за артиста другую дату или новые услуги", async () => {
    const free = await payment()
    assert.equal((await free.json()).skippedPayment, true)
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM orders"))?.n, 0)
    const otherDate = { ...payload, releaseDate: toReleaseDateYyyyMmDd(addWorkingDays(first, 1))! }
    const changed = await getLegacyDraftPricing({ ...draft, payload: otherDate }, "owner")
    assert.ok(changed.ok && !changed.retained && changed.quote.dateRub > 0)
    const extra = await finalizeUploadDraftCore({ ...draft, payload: { ...payload, requestAiCover: true } })
    assert.ok(!extra.ok && extra.status === 400 && extra.error.includes("оплатите"))
    assert.equal((await getLegacyDraftPricing({ ...draft, userId: "other@example.invalid" }, "owner")).ok, false)
    await execute("UPDATE tracks SET status = 'on_moderation' WHERE id = 'song'")
    assert.equal((await payment()).status, 409)
    await execute("UPDATE tracks SET status = 'rejected' WHERE id = 'song'")
  })

  await t.test("повторная оплата и смена оплаченной услуги исключены", async () => {
    const withCover = { ...payload, requestAiCover: true }
    await execute("UPDATE upload_drafts SET payload_json = ? WHERE id = ?", [JSON.stringify(withCover), draft.id])
    const current = (await getUploadDraftById(draft.id))!
    const quote = await getLegacyDraftPricing(current, "owner")
    assert.ok(quote.ok && quote.retained && quote.quote.amountRub > 0)
    const amountRub = quote.quote.amountRub
    const order = await createOrder({
      orderType: "upload_addon_bundle", userId: "owner", draftId: draft.id, totalAmount: amountRub.toFixed(2),
      tracksCount: 1, uploadAddonBundlePayloadJson: JSON.stringify({ ...withCover, releaseCharge: { dateRub: 0, amountRub } }),
    })
    assert.ok(await reserveLegacyDraftPayment(current, order.id))
    assert.equal(await reserveLegacyDraftPayment(current, "duplicate"), false)
    assert.equal((await payment()).status, 409)
    await updateOrderStatus(order.id, "paid")
    await execute("INSERT INTO wallet_order_fulfillments (order_id, user_id, state) VALUES (?, 'owner', 'review')", [order.id])
    assert.equal((await payment()).status, 409)
    await execute("UPDATE wallet_order_fulfillments SET state = 'completed' WHERE order_id = ?", [order.id])
    assert.deepEqual(await getPaidBundleAddonItemsForTrack((await getTrackById("song"))!), [{ type: "track_cover", quantity: 1 }])
    assert.equal((await (await payment()).json()).orderId, order.id)
    await execute("UPDATE upload_drafts SET bundle_order_id = NULL WHERE id = ?", [draft.id])
    assert.equal((await (await payment()).json()).orderId, order.id)
    const replaced = { ...payload, addons: { lyricsSync: { enabled: true, tracksCount: 1 } } }
    assert.equal((await getLegacyDraftPricing({ ...current, payload: replaced }, "owner")).ok, false)
    assert.equal((await getLegacyDraftPricing(current, "another")).ok, false)
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM orders"))?.n, 1)
  })

  await t.test("трек с релизом возвращается в тот же мастер без второго черновика", async () => {
    await execute(`INSERT INTO releases(id,user_id,kind,title,artist_name,cover_path,status,created_at,updated_at)
      VALUES ('release',?,'single','Song','Artist','','rejected',NOW(),NOW())`, [email])
    await execute("UPDATE tracks SET release_id = 'release' WHERE id = 'song'")
    const open = () => edit(request(), { params: Promise.resolve({ trackId: "song" }) })
    assert.equal((await (await open()).json()).continueHref, "/cabinet/upload/release?step=6")
    assert.equal((await payment()).status, 409)
    await execute("UPDATE releases SET user_id = 'other@example.invalid' WHERE id = 'release'")
    assert.equal((await open()).status, 404)
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM upload_drafts"))?.n, 1)
  })

  await t.test("старый альбом сохраняет только согласованную дату в обоих маршрутах", async () => {
    await execute(`UPDATE cabinet_users SET subscription_name = 'Fix', created_at = '2026-06-01',
      first_name = 'Test', last_name = 'Artist', phone = '+79000000000', registration_address = 'local',
      kyc_status = 'verified', purchased_tracks_balance = 0 WHERE id = 'owner'`)
    await execute(`INSERT INTO albums(id, user_id, title, artist_name, cover_path, release_date, created_at, updated_at)
      VALUES ('old', ?, 'Album', 'Artist', '', ?, NOW(), NOW())`, [email, releaseDate])
    await execute(`INSERT INTO tracks(id, user_id, album_id, track_name, artist_name, genre, cover_path, audio_path,
      status, release_date, created_at, updated_at) VALUES ('old-song',?,'old','Song','Artist','Other','','',
      'upload_pending',?,NOW(),NOW())`, [email, releaseDate])
    const send = () => finalizeAlbum(request(), { params: Promise.resolve({ albumId: "old" }) })
    const unpaid = await send()
    assert.equal(unpaid.status, 400)
    assert.match((await unpaid.json()).error, /оплатите/)
    assert.equal((await getTrackById("old-song"))?.status, "upload_pending")
    const source = await createUploadDraft({
      userId: email, kind: "single", status: "collecting", payload: { sourceTrackId: "old-song", addons: {}, releaseDate },
    })
    const separate = await getLegacyDraftPricing(source, "owner")
    assert.ok(!separate.ok && separate.status === 409)
    await execute("UPDATE tracks SET moderation_note = 'Исправьте' WHERE id = 'old-song'")
    const revised = await getLegacyDraftPricing(source, "owner")
    assert.ok(revised.ok && revised.retained)
    assert.match((await (await send()).json()).error, /Недостаточно оплаченных/)
    await execute("UPDATE tracks SET moderation_note = NULL WHERE id = 'old-song'")
    const album = await createUploadDraft({
      userId: email, kind: "album", status: "collecting", albumId: "old", payload: { addons: {}, releaseDate },
    })
    const price = await getLegacyDraftPricing(album, "owner")
    assert.ok(price.ok && !price.retained && price.quote.amountRub > 0)
    await execute("UPDATE tracks SET moderation_note = 'Исправьте' WHERE id = 'old-song'")
    const retained = await getLegacyDraftPricing(album, "owner")
    assert.ok(retained.ok && retained.retained && retained.quote.amountRub === 0)
    const move = async (date: string) => {
      await execute("UPDATE albums SET release_date = ? WHERE id = 'old'", [date])
      await execute("UPDATE tracks SET release_date = ? WHERE id = 'old-song'", [date])
      await execute("UPDATE upload_drafts SET payload_json = ? WHERE id = ?",
        [JSON.stringify({ addons: {}, releaseDate: date }), album.id])
      return (await getUploadDraftById(album.id))!
    }
    const tomorrow = addWorkingDays(parseLocalDateFromYyyyMmDd(formatMoscowDateString(new Date()))!, 1)
    const near = await move(toReleaseDateYyyyMmDd(tomorrow)!)
    // Проверка срока и оплаты пройдена. У аккаунта нет свободных слотов Fix.
    const blocked = await finalizeUploadDraftCore(near)
    assert.ok(!blocked.ok && blocked.status === 403 && blocked.error.includes("Недостаточно оплаченных"))
    assert.match((await (await send()).json()).error, /Недостаточно оплаченных/)
    const past = await move("2020-01-01")
    const expired = await finalizeUploadDraftCore(past)
    assert.ok(!expired.ok && expired.error.includes("прошлом"))
    assert.match((await (await send()).json()).error, /прошлом/)
    await execute("UPDATE upload_drafts SET status = 'finalized' WHERE id = ?", [album.id])
    await move(releaseDate)
    assert.match((await (await send()).json()).error, /Недостаточно оплаченных/)
    await execute("UPDATE tracks SET release_id = 'release' WHERE id = 'old-song'")
    assert.equal((await send()).status, 409)
    await execute("UPDATE albums SET user_id = 'other@example.invalid' WHERE id = 'old'")
    assert.equal((await send()).status, 404)
  })
})
