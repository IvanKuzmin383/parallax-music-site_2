import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import sharp from "sharp"
import { GET, POST } from "../app/api/cabinet/releases/[id]/submit/route"
import { POST as pay } from "../app/api/cabinet/releases/[id]/payment/create/route"
import { POST as finalizeAlbum } from "../app/api/cabinet/albums/[albumId]/finalize/route"
import { getPaidBundleAddonItemsForTrack } from "./track-ordered-upload-addons"
import { applyReleaseModerationStatus } from "./admin-release-moderation"
import { createCabinetArtistSubscriptionSlot } from "./cabinet-artist-subscriptions"
import { getSubscriptionPlanPurchaseBlockReason } from "./subscription-plan-eligibility"
import { isArtistSlotActive } from "./subscription-track-limits"
import { CABINET_SESSION_COOKIE, createCabinetSession } from "./cabinet-auth"
import { applyMigrations } from "./db"
import { closePool, execute, getPool, queryOne } from "./database"
import { currentOffer } from "./legal-acceptance"
import { formatMoscowDateString } from "./moscow-time"
import { addWorkingDays, parseLocalDateFromYyyyMmDd, toReleaseDateYyyyMmDd } from "./release-date-validation"
import { upsertServicePrice } from "./service-prices"
import { resubmitLegacyTrackFiles, resubmitLegacyTracks, submitNewLegacyTracks } from "./legacy-track-submission"
import { recallReleaseToDraft } from "./release-recall"
import { deleteRelease, getReleaseById, updateRelease } from "./releases"
import { getAlbumById } from "./albums"
import { replaceAdminCover } from "./album-cover-sync"
import { resolveCabinetSmartlinkContext } from "./cabinet-smartlink"
import { getReleaseCatalog } from "./cabinet/release-catalog"
import { getCabinetReleaseDetail } from "./cabinet/release-detail"
import { getPublicSmartlink } from "./smartlink"
import { GENRES, TRACK_MOODS } from "./track-constants"
import { deleteTrack, getTrackById, getTracksByReleaseId, updateTrack, updateTracksByAlbumId } from "./tracks"
import { createUploadDraft, getUploadDraftById } from "./upload-drafts"

test("Лимиты подписок и Fix при отправке релиза", async t => {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create({ extensions: { citext } })
  const dir = await mkdtemp(path.join(process.cwd(), "_tmp_fix_cycle_"))
  const cover = path.join(dir, "cover.png")
  const audio = path.join(dir, "silence.wav")
  t.after(async () => {
    process.env = saved
    await closePool()
    await db.close()
    for (const name of await readdir(dir)) await unlink(path.join(dir, name))
    await rmdir(dir)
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
  await db.exec("CREATE FUNCTION skip_finalization() RETURNS TRIGGER AS $$ BEGIN RETURN NULL; END; $$ LANGUAGE plpgsql")

  // Одна секунда тишины, PCM stereo 16 bit 44.1 kHz.
  const wav = Buffer.alloc(44100 * 4 + 44)
  wav.write("RIFF")
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(2, 22)
  wav.writeUInt32LE(44100, 24)
  wav.writeUInt32LE(44100 * 4, 28)
  wav.writeUInt16LE(4, 32)
  wav.writeUInt16LE(16, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  await writeFile(audio, wav, { flag: "wx" })
  await sharp({ create: { width: 3000, height: 3000, channels: 3, background: "#ddd" } }).png().toFile(cover)
  const date = new Date(Date.now() + 32 * 86400000)
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() + 1)

  async function addTrack(id: string, n: number) {
    await execute(
      `INSERT INTO tracks(id, user_id, release_id, track_name, artist_name, genre, mood, short_description,
        music_author, music_rights, is_instrumental, ai_labeling_json, cover_path, audio_path, status,
        created_at, updated_at, track_order)
       VALUES (?,?,?,?,'Artist',?,?,'Test','Author','Музыка написана мной. Есть проект',TRUE,?,?,?,'draft',NOW(),NOW(),?)`,
      [id + "-" + n, id + "@example.invalid", id, "Example " + n, GENRES[0], TRACK_MOODS[0],
        JSON.stringify({ mode: "human" }), cover, audio, n]
    )
  }
  async function setup(id: string, count = 1, balance = count, createdAt = "2026-06-01", plan = "Fix") {
    const email = id + "@example.invalid"
    await execute(
      `INSERT INTO cabinet_users(id, email, password_hash, created_at, artist_name, subscription_name,
        purchased_tracks_balance, kyc_status) VALUES (?,?,'-',?,'Artist',?,?,'verified')`,
      [id, email, createdAt, plan, balance]
    )
    await execute(
      `INSERT INTO releases(id, user_id, kind, title, artist_name, cover_path, release_date,
        cover_created_with_ai, created_at, updated_at) VALUES (?,?,?,'Example','Artist',?,?,'no',NOW(),NOW())`,
      [id, email, count === 1 ? "single" : "album", cover, date.toISOString().slice(0, 10)]
    )
    for (let i = 1; i <= count; i++) await addTrack(id, i)
    const url = "https://example.invalid/api/cabinet/releases/" + id
    const headers = { cookie: CABINET_SESSION_COOKIE + "=" + createCabinetSession(email), "content-type": "application/json" }
    const submit = async (expected = 200, prepare = false, expectedAmountRub = 0, payment = false) => {
      const request = new NextRequest(url + (payment ? "/payment/create" : "/submit"), {
        method: "POST",
        headers,
        body: JSON.stringify({
          consentOffer: true, offerHash: currentOffer().hash, expectedAmountRub,
          expectedUpdatedAt: (await getReleaseById(id))!.updatedAt, action: prepare ? "prepare_payment" : "submit",
        }),
      })
      const response = await (payment ? pay : POST)(request, { params: Promise.resolve({ id }) })
      const data = await response.json()
      assert.equal(response.status, expected, data.error)
      if (expected === 403) {
        if (plan === "Fix") assert.match(data.error, /Недостаточно оплаченных/)
        else assert.equal(data.code, "TRACK_LIMIT_EXCEEDED")
      }
      return data
    }
    const check = async (status: string, remaining: number, marks: boolean[]) => {
      const owner = await queryOne("SELECT purchased_tracks_balance FROM cabinet_users WHERE id = ?", [id])
      assert.equal(owner?.purchased_tracks_balance, remaining)
      assert.equal((await getReleaseById(id))?.status, status)
      const tracks = await getTracksByReleaseId(id)
      assert.deepEqual(tracks.map(track => track.status), marks.map(() => status))
      assert.deepEqual(tracks.map(track => track.fixPackCreditsCharged), marks)
    }
    const moderate = (status: "rejected" | "upload_pending") =>
      applyReleaseModerationStatus({ releaseId: id, status, moderationNote: "Исправить" })
    const price = async () => {
      const response = await GET(new NextRequest(url + "/submit", { headers }), { params: Promise.resolve({ id }) })
      assert.equal(response.status, 200)
      return (await response.json()).pricing
    }
    return { email, submit, moderate, check, price }
  }

  const today = parseLocalDateFromYyyyMmDd(formatMoscowDateString(new Date()))!
  const day = (n: number) => toReleaseDateYyyyMmDd(addWorkingDays(today, n))!

  const slot = (userId: string, subscriptionName: string, artistName: string | null, expired = false) =>
    createCabinetArtistSubscriptionSlot({
      userId, subscriptionName, artistName,
      subscriptionExpiresAt: expired ? "2020-01-01" : "2099-01-01",
    })
  async function addExisting(id: string, artist: string, status: string, n: number) {
    await addTrack(id, n)
    await execute("UPDATE tracks SET release_id = NULL, status = ?, artist_name = ? WHERE id = ?",
      [status, artist, id + "-" + n])
  }

  await t.test("Start: альбом на границе лимита проходит доработку, дополнительный трек блокируется", async () => {
    const id = "limit-start"
    const { submit, moderate, check } = await setup(id, 2, 0, undefined, "Start")
    await slot(id, "Start", "  ARTIST  ")
    await addExisting(id, "artist", "released", 10)
    for (const [i, status] of ["draft", "rejected", "postponed"].entries()) {
      await addExisting(id, "Artist", status, 11 + i)
    }
    await submit(200, true)
    await submit()
    await check("on_moderation", 0, [false, false])
    await moderate("upload_pending")
    await submit(200, true)
    await submit()
    await moderate("upload_pending")
    await addTrack(id, 3)
    for (const prepare of [true, false]) {
      const result = await submit(403, prepare)
      assert.equal(result.upgradePlan, "medium")
      assert.equal(result.multipleArtistSlots, false)
      assert.ok(!("remaining" in result))
    }
    assert.equal((await getReleaseById(id))?.status, "upload_pending")
    assert.equal((await getTrackById(id + "-3"))?.status, "draft")
    assert.ok(await deleteTrack(id + "-3", id))
    await submit()
    await check("on_moderation", 0, [false, false])
  })

  await t.test("лимит задаёт слот артиста, а не тариф другого исполнителя в кабинете", async () => {
    const id = "limit-medium"
    const { submit, moderate } = await setup(id, 2, 0, undefined, "Start")
    await slot(id, "Start", "Other")
    await slot(id, "Medium", "Artist")
    await slot(id, "Label", null, true)
    const statuses = ["on_moderation", "sent_to_platforms", "approved_by_platforms", "released"]
    for (const [i, status] of statuses.entries()) await addExisting(id, "ARTIST", status, i + 10)
    for (let i = 0; i < 3; i++) await addExisting(id, "Other", "released", i + 20)
    await submit()
    await moderate("rejected")
    await submit()
    await moderate("upload_pending")
    await addTrack(id, 3)
    const result = await submit(403)
    assert.equal(result.upgradePlan, "pro")
    assert.equal(result.multipleArtistSlots, true)
    await execute("UPDATE cabinet_user_artist_subscriptions SET subscription_name = 'Pro' WHERE user_id = ? AND artist_name = 'Artist'", [id])
    await submit()
  })

  await t.test("сверх лимита нельзя создать заказ, потратить баланс или занять свободный слот", async () => {
    const id = "limit-paid"
    const { submit } = await setup(id, 4, 0, undefined, "Start")
    await slot(id, "Start", null)
    await execute("UPDATE cabinet_users SET wallet_balance = 1500 WHERE id = ?", [id])
    await execute("UPDATE releases SET release_date = ?, accept_short_release_date = true WHERE id = ?", [day(7), id])
    await submit(403, true, 500)
    await submit(403, false, 500, true)
    assert.equal((await queryOne("SELECT wallet_balance FROM cabinet_users WHERE id = ?", [id]))?.wallet_balance, 1500)
    assert.equal((await queryOne("SELECT artist_name FROM cabinet_user_artist_subscriptions WHERE user_id = ?", [id]))?.artist_name, null)
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM orders WHERE release_id = ?", [id]))?.n, 0)
    assert.equal((await getReleaseById(id))?.status, "draft")
  })

  await t.test("для семи треков предлагается Pro, действующий Label снимает ограничение", async () => {
    const id = "limit-label"
    const { submit } = await setup(id, 7, 0, undefined, "Start")
    await slot(id, "Start", "Artist")
    assert.equal((await submit(403)).upgradePlan, "pro")
    await slot(id, "Label", "Other")
    await submit()
  })

  await t.test("черновики не мешают смене тарифа, слот действует до конца дня по Москве", () => {
    const tracks = ["released", "on_moderation", "upload_pending", "rejected", "postponed", "draft", "awaiting_payment"]
      .map(status => ({ status, artistName: "Artist" }))
    assert.equal(getSubscriptionPlanPurchaseBlockReason("start", tracks), null)
    assert.ok(getSubscriptionPlanPurchaseBlockReason("start", [...tracks, { status: "released", artistName: "Artist" }]))
    assert.equal(isArtistSlotActive("2027-01-01T21:00:00Z", new Date("2027-01-02T20:59:59Z")), true)
    assert.equal(isArtistSlotActive("2027-01-01T21:00:00Z", new Date("2027-01-02T21:00:00Z")), false)
  })

  await t.test("доработка после изменения прайса, нехватка денег и повтор после списания", async () => {
    const id = "paid-revision"
    const { submit, moderate, check, price } = await setup(id)
    const payAmount = (amount: number, status = 200) => submit(status, false, amount, true)
    const select = (tracksCount: number, releaseDate = day(7)) => execute(
      "UPDATE releases SET addons_json = ?, release_date = ?, accept_short_release_date = true WHERE id = ?",
      [JSON.stringify({ aiMastering: { enabled: true, tracksCount } }), releaseDate, id])
    const balance = async () => Number((await queryOne("SELECT wallet_balance FROM cabinet_users WHERE id = ?", [id]))?.wallet_balance)
    await execute("UPDATE cabinet_users SET wallet_balance = 800 WHERE id = ?", [id])
    await upsertServicePrice({ key: "ai_mastering", priceRub: 300 })
    await select(1)
    assert.equal((await submit(200, true, 800)).amountRub, 800)
    await payAmount(799, 409)
    assert.equal(await balance(), 800)
    const first = await payAmount(800)
    assert.equal(first.paid, true)
    assert.equal((await payAmount(800)).orderId, first.orderId)
    assert.equal(await balance(), 0)
    await submit()
    await moderate("upload_pending")
    await upsertServicePrice({ key: "ai_mastering", priceRub: 425.5 })
    assert.equal((await price()).prices.ai_mastering, 425.5)
    assert.equal((await submit(200, true)).requiresPayment, false)
    await submit()
    await check("on_moderation", 0, [true])
    await moderate("upload_pending")
    await select(2, day(4))
    assert.equal((await submit(200, true, 925.5)).amountRub, 925.5)
    await payAmount(925.5, 400)
    assert.equal((await price()).coverage.totalRub, 800)
    await execute("UPDATE cabinet_users SET wallet_balance = 2000 WHERE id = ?", [id])
    const second = await payAmount(925.5)
    assert.equal(second.paid, true)
    assert.equal((await payAmount(925.5)).orderId, second.orderId)
    assert.equal(await balance(), 1074.5)
    const row = await queryOne("SELECT upload_addon_bundle_payload_json FROM orders WHERE id = ?", [second.orderId])
    const addon = JSON.parse(row!.upload_addon_bundle_payload_json)
    assert.equal(addon.addons.aiMastering.tracksCount, 1)
    assert.equal(addon.releaseCharge.dateRub, 500)
    await submit()
    await check("on_moderation", 0, [true])
    assert.equal((await price()).coverage.totalRub, 1725.5)
    assert.deepEqual(await getPaidBundleAddonItemsForTrack((await getTracksByReleaseId(id))[0]),
      [{ type: "ai_mastering", quantity: 2 }])
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM orders WHERE release_id = ? AND status = 'paid'", [id]))?.n, 2)
    await moderate("upload_pending")
    await execute("UPDATE wallet_order_fulfillments SET state = 'review' WHERE order_id = ?", [second.orderId])
    await submit(409)
    await payAmount(925.5, 409)
    assert.equal(await balance(), 1074.5)
  })

  await t.test("согласованная модератором близкая дата без платного заказа не требует доплаты", async () => {
    const id = "date-revision"
    const { submit, price, check } = await setup(id)
    await submit()
    const [track] = await getTracksByReleaseId(id)
    await applyReleaseModerationStatus({
      releaseId: id, dateEdit: { track, patch: {}, date: day(1) }, status: "upload_pending",
    })
    assert.equal((await price()).coverage.date, day(1))
    await submit()
    await check("on_moderation", 0, [true])
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM orders WHERE release_id = ?", [id]))?.n, 0)
  })

  await t.test("миграция сохраняет день из истории до правок, данные другого заказа не засчитываются", async () => {
    const id = "previous-day"
    const { submit, moderate, price } = await setup(id)
    const first = (await getReleaseById(id))!.releaseDate
    await submit()
    await moderate("upload_pending")
    await execute("UPDATE releases SET pricing_snapshot = NULL, release_date = ?, accept_short_release_date = true WHERE id = ?", [day(4), id])
    await db.exec(await readFile(path.join(process.cwd(), "migrations", "060_release_pricing.sql"), "utf8"))
    assert.equal((await price()).coverage.date, first)
    assert.equal((await submit(200, true, 1000)).amountRub, 1000)
    await execute(
      `INSERT INTO orders (id, order_type, status, created_at, total_amount, user_id, release_id, upload_addon_bundle_payload_json)
       VALUES ('other-order', 'upload_addon_bundle', 'paid', NOW(), '500.00', ?, 'other-release', ?)`,
      [id, JSON.stringify({ releaseDate: first, addons: {} })])
    await execute("UPDATE releases SET release_date = ?, bundle_order_id = 'other-order' WHERE id = ?", [first, id])
    await submit(409)
    await submit(409, false, 1000, true)
    await execute("UPDATE releases SET bundle_order_id = NULL WHERE id = ?", [id])
    await submit()
  })

  await t.test("отказ и повтор запроса не удваивают возврат или списание", async () => {
    const { submit, moderate, check } = await setup("single")
    await submit()
    await check("on_moderation", 0, [true])
    await moderate("rejected")
    await moderate("rejected")
    await check("rejected", 1, [false])
    await submit()
    await submit()
    await check("on_moderation", 0, [true])
    await moderate("rejected")
    await check("rejected", 1, [false])
  })

  await t.test("если возвращённый слот занят, подготовка оплаты и отправка отклонены", async () => {
    const { submit, moderate, check } = await setup("spent")
    await submit()
    await moderate("rejected")
    await execute("UPDATE cabinet_users SET purchased_tracks_balance = 0 WHERE id = 'spent'")
    await submit(403, true)
    await submit(403)
    await check("rejected", 0, [false])
  })

  await t.test("доработка и отзыв с нулевым остатком сохраняют списание", async () => {
    const { email, submit, moderate, check } = await setup("revision")
    await submit()
    await moderate("upload_pending")
    await check("upload_pending", 0, [true])
    await submit()
    assert.ok((await recallReleaseToDraft("revision", email)).ok)
    await check("draft", 0, [true])
    await submit()
    await check("on_moderation", 0, [true])
  })

  await t.test("удаление отозванного альбома возвращает только занятые слоты после успешного удаления", async () => {
    const id = "delete-recalled"
    const { email, submit, check } = await setup(id, 2)
    await submit()
    const albumId = (await getReleaseById(id))!.albumId!
    assert.equal(await deleteRelease(id, email), false)
    assert.ok((await recallReleaseToDraft(id, email)).ok)
    await addTrack(id, 3)
    assert.equal(await deleteRelease(id, "single@example.invalid"), false)
    await db.exec(`CREATE FUNCTION refuse_delete() RETURNS TRIGGER AS $$ BEGIN RETURN NULL; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER stop_delete BEFORE DELETE ON releases FOR EACH ROW EXECUTE FUNCTION refuse_delete()`)
    await assert.rejects(deleteRelease(id, email), /Не удалось удалить черновик/)
    await check("draft", 0, [true, true, false])
    assert.ok(await getAlbumById(albumId))
    await db.exec("DROP TRIGGER stop_delete ON releases")
    assert.ok(await deleteRelease(id, email))
    assert.equal(await deleteRelease(id, email), false)
    assert.equal(await getReleaseById(id), null)
    assert.equal(await getAlbumById(albumId), null)
    assert.deepEqual(await getTracksByReleaseId(id), [])
    assert.equal((await queryOne("SELECT purchased_tracks_balance AS n FROM cabinet_users WHERE id = ?", [id]))?.n, 2)
    assert.ok((await readFile(cover)).length && (await readFile(audio)).length)
  })

  await t.test("повторная отправка меняет день альбома и треков вместе со снимком оплаты", async () => {
    const id = "album-move"
    const { submit, moderate, check, price } = await setup(id, 2)
    await submit()
    const albumId = (await getReleaseById(id))!.albumId!
    const original = (await getAlbumById(albumId))!
    await moderate("upload_pending")
    const next = day(18)
    assert.notEqual(original.releaseDate, next)
    await updateRelease(id, { title: "Новая версия", releaseDate: next })
    await db.exec(`CREATE FUNCTION refuse_move() RETURNS TRIGGER AS $$ BEGIN RETURN NULL; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER stop_move BEFORE UPDATE ON tracks FOR EACH ROW WHEN (OLD.id = 'album-move-2')
      EXECUTE FUNCTION refuse_move()`)
    await assert.rejects(submit(), /Не удалось обновить трек/)
    await check("upload_pending", 0, [true, true])
    assert.deepEqual(await getAlbumById(albumId), original)
    assert.equal((await price()).coverage.date, original.releaseDate)
    await db.exec("DROP TRIGGER stop_move ON tracks")
    await submit()
    await check("on_moderation", 0, [true, true])
    assert.equal((await getAlbumById(albumId))?.title, "Новая версия")
    assert.equal((await getAlbumById(albumId))?.releaseDate, next)
    assert.equal((await price()).coverage.date, next)
    assert.ok((await getTracksByReleaseId(id)).every(track => track.releaseDate === next))
  })

  await t.test("после отказа данные альбома обновляются вместе с треками, старые ссылки и файлы остаются", async t => {
    const id = "album-revision"
    const { email, submit, moderate, check } = await setup(id, 2, 0, undefined, "Label")
    await slot(id, "Label", null)
    await submit()
    const albumId = (await getReleaseById(id))!.albumId!
    const links = { spotify: "https://example.invalid/album" }
    await execute("UPDATE albums SET smartlink_slug = 'Old_Album', platform_links = ? WHERE id = ?",
      [JSON.stringify(links), albumId])
    await execute("UPDATE tracks SET smartlink_slug = 'Old_Track' WHERE id = ?", [id + "-1"])
    await moderate("rejected")
    const previous = (await getAlbumById(albumId))!
    const oldCover = await readFile(cover)
    const coverPath = path.join(dir, "revision.png")
    await sharp({ create: { width: 3000, height: 3000, channels: 3, background: "#137" } }).png().toFile(coverPath)
    t.after(() => unlink(coverPath))
    const revised = { title: "Новое название", artistName: "Другой артист", labelName: "Мой лейбл",
      coverPath, releaseDate: day(19) }
    assert.ok(await updateRelease(id, revised))
    await submit(200, true)
    assert.deepEqual(await getAlbumById(albumId), previous)
    await submit()
    await check("on_moderation", 0, [false, false])
    const album = (await getAlbumById(albumId))!
    assert.deepEqual(album, { ...previous, ...revised, updatedAt: album.updatedAt })
    const detail = await getCabinetReleaseDetail(email, id, true)
    assert.equal(detail?.release?.albumId, albumId)
    assert.equal(detail?.release?.title, revised.title)
    assert.equal(detail?.tracks.length, 2)
    for (const track of detail!.tracks) {
      assert.equal(track.albumId, albumId)
      assert.equal(track.artistName, revised.artistName)
      assert.equal(track.labelName, revised.labelName)
      assert.equal(track.coverPath, coverPath)
      assert.equal(track.releaseDate, revised.releaseDate)
      assert.equal(track.audioPath, audio)
    }
    const editor = await resolveCabinetSmartlinkContext(albumId, email)
    assert.equal(editor?.title, revised.title)
    assert.equal(editor?.artist, revised.artistName)
    assert.equal(await getPublicSmartlink("Old_Album"), null)
    await applyReleaseModerationStatus({ releaseId: id, status: "released" })
    const link = await getPublicSmartlink("Old_Album")
    assert.equal(link?.id, albumId)
    assert.equal(link?.title, revised.title)
    assert.equal(link?.artistName, revised.artistName)
    assert.equal(link?.coverPath, coverPath)
    assert.deepEqual(link?.platformLinks, links)
    assert.equal((await getPublicSmartlink("Old_Track"))?.id, id + "-1")
    assert.deepEqual(await readFile(cover), oldCover)
    assert.deepEqual(await readFile(audio), wav)
  })

  await t.test("каталог и карточка показывают только свой публичный адрес альбома", async () => {
    const id = "linked-album"
    const { email, submit } = await setup(id, 2)
    await submit()
    const albumId = (await getReleaseById(id))!.albumId!
    const getLink = async () => (await getCabinetReleaseDetail(email, id, true))?.albumLink
    const list = async () => (await getReleaseCatalog(email, new URLSearchParams("view=catalog"))).releases
    const slug = "Shared_Album"
    const platformLinks = { vk: "https://example.invalid/vk" }
    await execute("UPDATE albums SET smartlink_slug = ?, platform_links = ? WHERE id = ?",
      [slug, JSON.stringify(platformLinks), albumId])
    assert.equal(await getLink(), undefined)
    assert.equal((await list())[0]?.publicSmartlinkSlug, undefined)
    await applyReleaseModerationStatus({ releaseId: id, status: "released" })
    assert.deepEqual(await getLink(), { slug, platformLinks })
    assert.equal((await list())[0].publicSmartlinkSlug, slug)
    assert.equal(await getCabinetReleaseDetail("someone@example.invalid", id, true), null)
    await execute("UPDATE tracks SET smartlink_slug = 'Single_Link' WHERE id = ?", [id + "-1"])
    assert.equal((await list())[0].publicSmartlinkSlug, "Single_Link")
    assert.equal((await getLink())?.slug, slug)
    await execute("UPDATE tracks SET smartlink_slug = NULL, release_id = NULL WHERE album_id = ?", [albumId])
    await execute("UPDATE releases SET album_id = NULL WHERE id = ?", [id])
    assert.equal((await list()).find(item => item.id === albumId)?.publicSmartlinkSlug, slug)
    assert.deepEqual((await getCabinetReleaseDetail(email, albumId, true))?.albumLink, { slug, platformLinks })
    await execute("UPDATE albums SET cover_path = '' WHERE id = ?", [albumId])
    assert.equal((await getCabinetReleaseDetail(email, albumId, true))?.albumLink, undefined)
    assert.equal((await list()).find(item => item.id === albumId)?.publicSmartlinkSlug, undefined)
  })

  await t.test("админ меняет ссылки старого альбома без потери отдельных адресов и частичных записей", async () => {
    const id = "bulk-links"
    const { email, submit } = await setup(id, 2)
    await submit()
    const albumId = (await getReleaseById(id))!.albumId!
    const links = { vk: "https://example.invalid/album" }
    await execute("UPDATE albums SET smartlink_slug = 'Old_Bulk', platform_links = ? WHERE id = ?",
      [JSON.stringify(links), albumId])
    await execute("UPDATE tracks SET smartlink_slug = 'Track_Bulk', platform_links = ? WHERE id = ?",
      [JSON.stringify({ vk: "https://example.invalid/track" }), id + "-1"])
    await applyReleaseModerationStatus({ releaseId: id, status: "released" })
    const spotify = "https://example.invalid/spotify"
    const tracks = await updateTracksByAlbumId(albumId, { platformLinks: { spotify } })
    assert.deepEqual((await getPublicSmartlink("Old_Bulk"))?.platformLinks, { ...links, spotify })
    assert.deepEqual((await getPublicSmartlink("Track_Bulk"))?.platformLinks,
      { vk: "https://example.invalid/track", spotify })
    assert.equal(tracks[1].smartlinkSlug, undefined)
    await updateTracksByAlbumId(albumId, { platformLinks: { spotify: "" } })
    assert.deepEqual((await getPublicSmartlink("Old_Bulk"))?.platformLinks, links)
    await db.exec(`CREATE FUNCTION refuse_bulk() RETURNS TRIGGER AS $$ BEGIN RETURN NULL; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER stop_bulk BEFORE UPDATE ON tracks FOR EACH ROW WHEN (OLD.id = 'bulk-links-2')
      EXECUTE FUNCTION refuse_bulk()`)
    await assert.rejects(updateTracksByAlbumId(albumId, { platformLinks: { vk: "" } }), /обновить весь альбом/)
    await db.exec("DROP TRIGGER stop_bulk ON tracks")
    assert.deepEqual((await getPublicSmartlink("Old_Bulk"))?.platformLinks, links)
    assert.equal((await getPublicSmartlink("Track_Bulk"))?.platformLinks.vk, "https://example.invalid/track")
    await execute("UPDATE tracks SET user_id = 'other@example.invalid' WHERE id = ?", [id + "-2"])
    assert.equal(await resolveCabinetSmartlinkContext(albumId, email), null)
    assert.equal(await resolveCabinetSmartlinkContext(id, email), null)
    assert.equal(await resolveCabinetSmartlinkContext(id + "-1", email), null)
    await assert.rejects(updateTracksByAlbumId(albumId, { platformLinks: { vk: "" } }), /Владелец/)
    assert.deepEqual((await getPublicSmartlink("Old_Bulk"))?.platformLinks, links)
  })

  await t.test("посторонний трек в альбоме блокирует замену данных до списания Fix", async () => {
    const id = "album-mixed"
    const { submit, moderate, check } = await setup(id, 2)
    await submit()
    await moderate("rejected")
    const albumId = (await getReleaseById(id))!.albumId!
    const original = await getAlbumById(albumId)
    await addExisting(id, "Artist", "released", 3)
    await execute("UPDATE tracks SET album_id = ? WHERE id = ?", [albumId, id + "-3"])
    await updateRelease(id, { title: "Не публиковать" })
    await submit(409)
    await check("rejected", 2, [false, false])
    assert.deepEqual(await getAlbumById(albumId), original)
  })

  await t.test("замена WAV не теряет оплаченный слот и не дублирует возврат", async () => {
    const { submit, moderate, check } = await setup("replace")
    await submit()
    assert.equal(await deleteTrack("replace-1", "replace"), false)
    await moderate("upload_pending")
    assert.ok(await deleteTrack("replace-1", "replace"))
    assert.equal(await deleteTrack("replace-1", "replace"), false)
    await check("upload_pending", 1, [])
    await addTrack("replace", 2)
    await submit()
    await check("on_moderation", 0, [true])
    await moderate("rejected")
    assert.ok(await deleteTrack("replace-2", "replace"))
    await check("rejected", 1, [])
    await addTrack("replace", 3)
    await submit()
    await check("on_moderation", 0, [true])
  })

  await t.test("при доработке оплачивается только добавленный трек", async () => {
    const { submit, moderate, check } = await setup("extra", 2, 3)
    await submit()
    await moderate("upload_pending")
    await addTrack("extra", 3)
    await submit()
    await check("on_moderation", 0, [true, true, true])
  })

  await t.test("сбой на втором треке откатывает и отказ, и повторную отправку", async () => {
    const { submit, moderate, check } = await setup("rollback", 2)
    await submit()
    await db.exec(`CREATE FUNCTION fail_second() RETURNS TRIGGER AS $$ BEGIN
      RAISE EXCEPTION 'failure on track 2';
    END; $$ LANGUAGE plpgsql`)
    const fail = () => db.exec(`CREATE TRIGGER stop_update BEFORE UPDATE ON tracks
      FOR EACH ROW WHEN (OLD.id = 'rollback-2') EXECUTE FUNCTION fail_second()`)
    await fail()
    await assert.rejects(moderate("rejected"), /failure on track 2/)
    await check("on_moderation", 0, [true, true])
    await db.exec("DROP TRIGGER stop_update ON tracks")
    await moderate("rejected")
    await check("rejected", 2, [false, false])
    await fail()
    await assert.rejects(submit(), /failure on track 2/)
    await check("rejected", 2, [false, false])
    await db.exec("DROP TRIGGER stop_update ON tracks")
    await submit()
    await check("on_moderation", 0, [true, true])
  })

  await t.test("отказ с устаревшей версией трека не возвращает слот", async () => {
    const { submit, check } = await setup("conflict")
    await submit()
    assert.equal(await updateTrack("conflict-1", { status: "rejected" }, "2001-01-01T00:00:00Z"), null)
    await check("on_moderation", 0, [true])
  })

  await t.test("старый черновик сингла списывает и возвращает слот только один раз", async () => {
    const id = "legacy"
    const { email, check } = await setup(id)
    const owner = { email, id, subscriptionName: "Fix" }
    const draft = await createUploadDraft({ userId: email, kind: "single", status: "collecting", payload: { addons: {} } })
    const [example] = await getTracksByReleaseId(id)
    const input = { ...example, releaseId: undefined }
    const initial = await submitNewLegacyTracks(owner, draft, [input])
    assert.ok(initial.ok)
    const trackId = initial.tracks[0].id
    assert.equal(initial.tracks[0].fixPackCreditsCharged, true)
    assert.equal((await submitNewLegacyTracks(owner, draft, [input])).ok, false)
    await check("draft", 0, [false])
    await updateTrack(trackId, { status: "rejected" })
    const rejected = await updateTrack(trackId, { status: "rejected" })
    assert.ok(rejected)
    assert.equal(rejected.fixPackCreditsCharged, false)
    await check("draft", 1, [false])
    const edit = () => createUploadDraft({
      userId: email, kind: "single", status: "collecting", payload: { sourceTrackId: trackId, addons: {} },
    })
    const nextDraft = await edit()
    const retry = () => resubmitLegacyTrackFiles(
      owner, { sourceTrack: rejected, changes: {}, draft: nextDraft }, { source: audio, dir },
      { source: cover, dir, ext: "png" }
    )
    await execute("UPDATE cabinet_users SET purchased_tracks_balance = 0 WHERE id = ?", [id])
    const denied = await retry()
    assert.ok(!denied.ok && denied.status === 403)
    assert.equal((await getUploadDraftById(nextDraft.id))?.status, "collecting")
    assert.equal((await getTrackById(trackId))?.status, "rejected")
    await execute("UPDATE cabinet_users SET purchased_tracks_balance = 1 WHERE id = ?", [id])
    await db.exec("CREATE TRIGGER skip_finalize BEFORE UPDATE ON upload_drafts FOR EACH ROW EXECUTE FUNCTION skip_finalization()")
    await assert.rejects(retry(), /Не удалось обновить черновик/)
    await check("draft", 1, [false])
    assert.equal((await getTrackById(trackId))?.status, "rejected")
    assert.equal((await getTrackById(trackId))?.fixPackCreditsCharged, false)
    assert.equal((await getTrackById(trackId))?.audioPath, audio)
    assert.equal((await getTrackById(trackId))?.coverPath, cover)
    assert.deepEqual((await readdir(dir)).sort(), ["cover.png", "silence.wav"])
    await db.exec("DROP TRIGGER skip_finalize ON upload_drafts")
    assert.ok((await retry()).ok)
    assert.notEqual((await getTrackById(trackId))?.audioPath, audio)
    assert.notEqual((await getTrackById(trackId))?.coverPath, cover)
    assert.equal((await readdir(dir)).length, 4)
    assert.equal((await getUploadDraftById(nextDraft.id))?.status, "finalized")
    const stale = await retry()
    assert.ok(!stale.ok && stale.status === 409)
    assert.equal((await readdir(dir)).length, 4)
    const pending = await updateTrack(trackId, { status: "upload_pending" })
    assert.ok(pending?.fixPackCreditsCharged)
    const revision = await resubmitLegacyTracks(owner, { sourceTrack: pending, changes: {}, draft: await edit() })
    assert.ok(revision.ok)
    assert.equal(revision.tracks[0].fixPackCreditsCharged, true)
    await check("draft", 0, [false])
  })

  await t.test("старый альбом с разными отметками оплаты списывает один слот за новый трек", async () => {
    const id = "oldalbum"
    const { email, check } = await setup(id, 2, 3)
    const owner = { email, id, subscriptionName: "Fix" }
    const draft = await createUploadDraft({ userId: email, kind: "album", status: "collecting", payload: { addons: {} } })
    const inputs = (await getTracksByReleaseId(id)).map(track => ({ ...track, releaseId: undefined }))
    const result = await submitNewLegacyTracks(owner, draft, inputs, {
      userId: email, title: "Test", artistName: "Artist", labelName: "Label", coverPath: cover,
    })
    assert.ok(result.ok && result.album)
    assert.equal(result.draft.albumId, result.album.id)
    await check("draft", 1, [false, false])
    const paid = await updateTrack(result.tracks[0].id, { status: "upload_pending" })
    assert.ok(paid?.fixPackCreditsCharged)
    const unpaid = await updateTrack(result.tracks[1].id, { status: "rejected" })
    assert.ok(unpaid && !unpaid.fixPackCreditsCharged)
    await check("draft", 2, [false, false])
    const retry = await resubmitLegacyTracks(owner, {
      albumId: result.album.id, tracks: [paid, unpaid], draft: result.draft,
    })
    assert.ok(retry.ok)
    assert.ok(retry.tracks.every(track => track.status === "on_moderation" && track.fixPackCreditsCharged))
    await check("draft", 1, [false, false])
    await execute(
      `UPDATE cabinet_users SET first_name = 'Test', last_name = 'Artist', phone = '+79000000000',
        registration_address = 'local' WHERE id = ?`, [id])
    const albumId = result.album.id
    await execute("UPDATE albums SET release_date = ? WHERE id = ?", [day(1), albumId])
    await execute("UPDATE tracks SET release_date = ?, status = 'upload_pending' WHERE album_id = ?", [day(1), albumId])
    const response = await finalizeAlbum(new NextRequest("https://example.invalid/", {
      method: "POST", headers: { cookie: CABINET_SESSION_COOKIE + "=" + createCabinetSession(email) },
    }), { params: Promise.resolve({ albumId }) })
    const submitted = await response.json()
    assert.equal(response.status, 200, submitted.error)
    assert.equal(submitted.tracks.length, 2)
    assert.ok(submitted.tracks.every((track: { status: string }) => track.status === "on_moderation"))
    await check("draft", 1, [false, false])
    await updateTracksByAlbumId(result.album.id, { status: "rejected" })
    await updateTracksByAlbumId(result.album.id, { status: "rejected" })
    await check("draft", 3, [false, false])
  })

  await t.test("отзыв старого Fix не создаёт фиктивную отметку оплаты", async () => {
    const { email, submit, moderate, check } = await setup("old", 1, 5, "2025-01-01")
    await submit()
    assert.ok((await recallReleaseToDraft("old", email)).ok)
    await check("draft", 5, [false])
    await submit()
    await moderate("rejected")
    await check("rejected", 5, [false])
  })

  await t.test("обложка синхронизируется с релизом, старый файл сохраняется при сбое и конфликте", async () => {
    const id = "shared-cover"
    const { email, check } = await setup(id, 2)
    await execute(`INSERT INTO albums(id, user_id, title, artist_name, cover_path, created_at, updated_at)
      VALUES (?,?,'Test','Artist',?,NOW(),NOW())`, [id, email, cover])
    await execute("UPDATE releases SET album_id = ? WHERE id = ?", [id, id])
    await execute("UPDATE tracks SET album_id = ?, needs_ai_cover = TRUE WHERE release_id = ?", [id, id])
    const [original, other] = await getTracksByReleaseId(id)
    const oldFiles = (await readdir(dir)).sort()
    const replace = () => replaceAdminCover(original, cover, dir, "png")
    await execute("UPDATE tracks SET user_id = 'other@example.invalid' WHERE id = ?", [other.id])
    assert.equal(await replace(), null)
    await execute("UPDATE tracks SET user_id = ? WHERE id = ?", [email, other.id])
    await db.exec(`CREATE TRIGGER skip_cover BEFORE UPDATE ON tracks
      FOR EACH ROW WHEN (OLD.id = 'shared-cover-2') EXECUTE FUNCTION skip_finalization()`)
    await assert.rejects(replace(), /обложку/)
    await db.exec("DROP TRIGGER skip_cover ON tracks")
    assert.deepEqual((await readdir(dir)).sort(), oldFiles)
    const verify = async (file: string, needsAiCover: boolean) => {
      assert.equal((await getAlbumById(id))?.coverPath, file)
      assert.equal((await getReleaseById(id))?.coverPath, file)
      const tracks = await getTracksByReleaseId(id)
      assert.ok(tracks.every(t => t.coverPath === file && t.needsAiCover === needsAiCover))
      assert.deepEqual(await readFile(file), await readFile(cover))
      await check("draft", 2, [false, false])
    }
    await verify(cover, true)
    const updated = await replace()
    assert.ok(updated && updated.coverPath !== cover)
    assert.equal(await replace(), null)
    await verify(updated.coverPath, false)
    const final = await replaceAdminCover(updated, cover, dir, "png")
    assert.ok(final && final.coverPath !== updated.coverPath)
    await verify(final.coverPath, false)
    await assert.rejects(readFile(updated.coverPath), { code: "ENOENT" })
  })

  await t.test("замена обложки сингла без альбома обновляет также релиз", async () => {
    await setup("cover-single")
    const [track] = await getTracksByReleaseId("cover-single")
    const saved = await replaceAdminCover(track, cover, dir, "png")
    assert.ok(saved && saved.coverPath !== cover)
    assert.equal((await getReleaseById("cover-single"))?.coverPath, saved.coverPath)
    assert.deepEqual(await readFile(saved.coverPath), await readFile(cover))
  })

  await t.test("дата, обложка, WAV и слот Fix старого альбома меняются только при успешной отправке", async () => {
    const id = "cover-resubmit"
    const { email, check } = await setup(id, 2, 2)
    const owner = { email, id, subscriptionName: "Fix" }
    const draft = await createUploadDraft({ userId: email, kind: "album", status: "collecting", payload: { addons: {} } })
    const inputs = (await getTracksByReleaseId(id)).map(t => ({ ...t, releaseId: undefined, releaseDate: day(30) }))
    const initial = await submitNewLegacyTracks(owner, draft, inputs, {
      userId: email, title: "Test", artistName: "Artist", labelName: "Label", coverPath: cover, releaseDate: day(30),
    })
    assert.ok(initial.ok && initial.album)
    const albumId = initial.album.id
    const rejected = await updateTrack(initial.tracks[0].id, { status: "rejected" })
    assert.ok(rejected)
    const edit = await createUploadDraft({
      userId: email, kind: "single", status: "collecting", payload: { sourceTrackId: rejected.id, addons: {} },
    })
    const submit = () => resubmitLegacyTrackFiles(owner, {
      sourceTrack: rejected, changes: { releaseDate: day(35) }, draft: edit,
    }, { source: audio, dir }, { source: cover, dir, ext: "png" })
    const verify = async (file: string, releaseDate: string, slots: number) => {
      const album = await getAlbumById(albumId)
      assert.equal(album?.coverPath, file)
      assert.equal(album?.releaseDate, releaseDate)
      for (const t of initial.tracks) {
        const current = await getTrackById(t.id)
        assert.equal(current?.coverPath, file)
        assert.equal(current?.releaseDate, releaseDate)
      }
      await check("draft", slots, [false, false])
    }
    const files = (await readdir(dir)).sort()
    await db.exec("CREATE TRIGGER skip_retry BEFORE UPDATE ON upload_drafts FOR EACH ROW EXECUTE FUNCTION skip_finalization()")
    await assert.rejects(submit(), /черновик/)
    await db.exec("DROP TRIGGER skip_retry ON upload_drafts")
    assert.deepEqual((await readdir(dir)).sort(), files)
    assert.equal((await getTrackById(rejected.id))?.audioPath, audio)
    await verify(cover, day(30), 1)
    const saved = await submit()
    assert.ok(saved.ok && saved.tracks[0].coverPath !== cover && saved.tracks[0].audioPath !== audio)
    await verify(saved.tracks[0].coverPath, day(35), 0)
  })
})
