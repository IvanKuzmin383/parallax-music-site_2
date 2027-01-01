import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdtemp, readdir, readFile, rm, truncate } from "node:fs/promises"
import path from "node:path"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { POST as mastering } from "../app/api/cabinet/payments/ai-mastering/create/route"
import { GET as getTools, POST as choose } from "../app/api/cabinet/tools/smartlinks/route"
import { GET as getTool, PATCH as patchTool } from "../app/api/cabinet/tools/smartlinks/[id]/route"
import { POST as changeCover } from "../app/api/cabinet/tools/smartlinks/[id]/cover/route"
import { POST as changeAudio } from "../app/api/cabinet/tools/smartlinks/[id]/audio/route"
import { PATCH as saveRelease } from "../app/api/cabinet/smartlink/[id]/route"
import { getPublicSmartlink } from "./smartlink"
import { TOOLS_SMARTLINK_ACTIVE_DAYS } from "./tools-smartlink-pricing"
import { POST as smartlink } from "../app/api/cabinet/payments/tools-smartlink/create/route"
import { CABINET_SESSION_COOKIE, createCabinetSession } from "./cabinet-auth"
import { getSmartlinkById, isSmartlinkPubliclyActive, updateSmartlink } from "./cabinet-smartlinks"
import { applyMigrations } from "./db"
import { closePool, execute, getPool, queryOne } from "./database"

test("Оплата смартлинка и пакета WAV в изолированном кабинете", async t => {
  const saved = process.env
  const root = await mkdtemp(path.join(process.cwd(), "_tmp_wallet_claims_"))
  const media = path.join(root, "ai-mastering-orders")
  process.env = {
    NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated", UPLOADS_STORAGE_ROOT: root,
    NEXT_PUBLIC_SITE_URL: "https://example.invalid",
  }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    await db.close()
    process.env = saved
    assert.equal(path.dirname(root), process.cwd())
    assert.ok(path.basename(root).startsWith("_tmp_wallet_claims_"))
    await rm(root, { recursive: true, force: true })
  })

  // PGlite открывает одно соединение. Встраиваем второй запрос в паузу
  // после фиксации списания и до активации, вне транзакции первого.
  let beforeActivation: (() => Promise<void>) | undefined
  let afterUploadLink: ((batchId: string) => Promise<void>) | undefined
  let failAfterPublish = false
  let locks = 0
  const run = async (sql: string, values: unknown[] = []) => {
    if (/FROM smartlinks WHERE id = .* FOR UPDATE/.test(sql)) locks++
    if (beforeActivation && sql.includes("UPDATE smartlinks SET status = 'active'")) {
      const callback = beforeActivation
      beforeActivation = undefined
      await callback()
    }
    if (failAfterPublish && sql.includes("UPDATE wallet_checkout_requests SET order_id")) {
      failAfterPublish = false
      throw new Error("TEST_LOST_CONNECTION")
    }
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    if (afterUploadLink && sql.includes("UPDATE ai_mastering_uploads SET order_id")) {
      const callback = afterUploadLink
      afterUploadLink = undefined
      await callback(String(values[1]))
    }
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })
  await applyMigrations()
  await db.exec(`
    INSERT INTO cabinet_users(id, email, password_hash, created_at, wallet_balance)
      VALUES ('owner', 'owner@example.invalid', '-', NOW(), 10000);
    INSERT INTO service_prices(key, price_rub, updated_at)
      VALUES ('tools_smartlink', 200, NOW()), ('ai_mastering', 500, NOW());
    INSERT INTO smartlinks(id, user_id, slug, cover_path)
      VALUES ('link', 'owner', 'One_Link', 'cover.jpg'), ('deleted', 'owner', 'Deleted', 'cover.jpg');
  `)
  const cookie = CABINET_SESSION_COOKIE + "=" + createCabinetSession("owner@example.invalid")
  const payLink = (smartlinkId: string, requestId = randomUUID()) => smartlink(
    new NextRequest("https://example.invalid/", {
      method: "POST", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ smartlinkId, requestId, expectedAmountRub: 200 }),
    }))
  const balance = () => queryOne(`SELECT wallet_balance,
    (SELECT COUNT(*)::int FROM cabinet_balance_transactions WHERE user_id = 'owner') AS movements
    FROM cabinet_users WHERE id = 'owner'`)
  const state = (key: string) => queryOne(`
    SELECT r.order_id, o.status, w.state FROM wallet_checkout_requests r
    LEFT JOIN orders o ON o.id = r.order_id LEFT JOIN wallet_order_fulfillments w ON w.order_id = o.id
    WHERE r.request_id = ?`, [key])

  const target = (id: string) => ({ params: Promise.resolve({ id }) })
  const request = (method = "GET", payload?: unknown) => new NextRequest("https://example.invalid/", {
    method, headers: { cookie }, body: JSON.stringify(payload),
  })
  const pick = (fromReleaseId: string) => choose(request("POST", { fromReleaseId }))
  await t.test("свой альбом с этапа модерации, без подписки и повторных ссылок", async () => {
    await db.exec(`
      INSERT INTO releases(id,user_id,kind,title,artist_name,status,created_at,updated_at)
        VALUES ('own','owner@example.invalid','album','Album','Artist','on_moderation',NOW(),NOW());
      INSERT INTO tracks(id,user_id,release_id,track_name,artist_name,genre,cover_path,audio_path,status,created_at,updated_at)
        VALUES ('part1','owner@example.invalid','own','Part 1','Artist','rock','cover.jpg','','on_moderation',NOW(),NOW()),
               ('part2','owner@example.invalid','own','Part 2','Artist','rock','cover.jpg','','on_moderation',NOW(),NOW()),
               ('foreign','other@example.invalid',NULL,'Song','Other','rock','cover.jpg','','released',NOW(),NOW())`)
    assert.equal((await pick("foreign")).status, 404)
    assert.equal((await pick(" ")).status, 400)
    assert.equal((await choose(request("POST", { mode: "promo", status: "active" }))).status, 400)
    const save = (id: string) => saveRelease(request("PATCH", { ensureSlug: true, smartlinkPublic: true }), target(id))
    for (const status of ["draft", "awaiting_payment", "upload_pending", "rejected", "postponed"]) {
      await execute("UPDATE releases SET status = ? WHERE id = 'own'", [status])
      assert.equal((await pick("own")).status, 403)
      assert.equal((await save("part2")).status, 403)
    }
    const count = () => queryOne("SELECT count(*)::int AS n FROM tracks WHERE smartlink_slug IS NOT NULL")
    assert.deepEqual(await count(), { n: 0 })
    let slug: string | undefined
    for (const status of ["on_moderation", "sent_to_platforms", "approved_by_platforms", "released"]) {
      await execute("UPDATE releases SET status = ? WHERE id = 'own'", [status])
      await execute("UPDATE tracks SET status = ? WHERE release_id = 'own'", [status])
      for (const id of ["own", "part2"]) {
        assert.deepEqual(await (await pick(id)).json(), { editorPath: "/cabinet/distribution/music/own/smartlink" })
        const response = await save(id)
        const data = await response.json()
        assert.equal(response.status, 200, JSON.stringify(data))
        assert.equal(data.isPublic, true)
        assert.ok(data.smartlinkSlug)
        slug ??= data.smartlinkSlug
        assert.equal(data.smartlinkSlug, slug)
        const page = await getPublicSmartlink(data.smartlinkSlug)
        assert.equal(page?.id, "part1")
        assert.equal(page?.title, "Album")
      }
    }
    assert.deepEqual(await count(), { n: 1 })
    await execute("UPDATE releases SET status = 'postponed' WHERE id = 'own'")
    assert.equal(await getPublicSmartlink(slug!), null)
    await execute("UPDATE releases SET status = 'released' WHERE id = 'own'")
    assert.equal((await getPublicSmartlink(slug!))?.slug, slug)
    assert.deepEqual(await queryOne("SELECT COUNT(*)::int AS n FROM smartlinks WHERE track_id IS NOT NULL"), { n: 0 })
    assert.deepEqual(await balance(), { wallet_balance: 10000, movements: 0 })
  })

  await t.test("старый импорт сохраняет адрес, не допускает замены релиза и списания", async () => {
    await db.exec(`
      INSERT INTO tracks(id,user_id,track_name,artist_name,genre,cover_path,audio_path,status,created_at,updated_at)
        VALUES ('source','owner@example.invalid','Song','Artist','rock','cover.jpg','','released',NOW(),NOW());
      INSERT INTO smartlinks(id,user_id,slug,title,cover_path,mode,track_id,status)
        VALUES ('old','owner','Old_Link','Song','cover.jpg','promo','source','active')`)
    assert.deepEqual(await (await pick("source")).json(), { editorPath: "/cabinet/tools/smartlinks/old" })
    assert.equal((await getPublicSmartlink("Old_Link"))?.id, "old")
    const info = await (await getTool(request(), target("old"))).json()
    assert.equal(info.needsPayment, false)
    assert.equal(info.isReleaseBound, true)
    assert.equal((await saveRelease(request("PATCH", { ensureSlug: true }), target("source"))).status, 409)
    assert.equal((await patchTool(request("PATCH", { title: "Other" }), target("old"))).status, 403)
    assert.equal((await changeAudio(request("POST"), target("old"))).status, 403)
    assert.equal((await changeCover(request("POST"), target("old"))).status, 403)
    await execute("UPDATE tracks SET status = 'rejected' WHERE id = 'source'")
    assert.equal(await getPublicSmartlink("Old_Link"), null)
    assert.equal((await payLink("old")).status, 400)
    assert.deepEqual(await balance(), { wallet_balance: 10000, movements: 0 })
  })

  await t.test("внешний релиз того же владельца требует оплаты по цене из админки", async () => {
    const draft = await choose(request("POST", { title: "Other", artistName: "Artist" }))
    assert.equal(draft.status, 201)
    const { id, slug } = await draft.json()
    await updateSmartlink(id, { coverPath: "other.jpg" })
    const info = await (await patchTool(request("PATCH", { status: "active", mode: "promo", trackId: "part1" }), target(id))).json()
    assert.equal(info.isReleaseBound, false)
    assert.equal(info.needsPayment, true)
    assert.equal(info.priceRub, 200)
    assert.equal((await (await getTools(request())).json()).priceRub, 200)
    assert.equal(await getPublicSmartlink(slug), null)
  })

  await t.test("две вкладки и повтор ответа дают одну активацию и одно списание", async () => {
    const first = randomUUID()
    const second = randomUUID()
    let response: number | undefined
    failAfterPublish = true
    await assert.rejects(payLink("link", first), /TEST_LOST_CONNECTION/)
    assert.equal(await state(first), undefined)
    assert.deepEqual((await db.query("SELECT id FROM orders WHERE release_id = 'link'")).rows, [])
    beforeActivation = async () => { response = (await payLink("link", second)).status }
    const receipt = await payLink("link", first)
    assert.equal(receipt.status, 200)
    assert.equal(response, 400)
    assert.equal(locks, 2)
    assert.equal((await state(first))?.state, "completed")
    assert.equal((await state(second))?.status, "failed")
    assert.equal((await state(second))?.state, null)
    const active = (await getSmartlinkById("link"))!
    assert.ok(isSmartlinkPubliclyActive(active))
    assert.equal(Math.round((Date.parse(active.paidUntil!) - Date.now()) / 86400000), TOOLS_SMARTLINK_ACTIVE_DAYS)
    assert.equal((await (await payLink("link", first)).json()).orderId, (await receipt.json()).orderId)
    assert.equal((await payLink("link")).status, 400)
    assert.deepEqual((await updateSmartlink("link", { title: "Новый заголовок" }))?.paidUntil, active.paidUntil)
    assert.deepEqual(await balance(), { wallet_balance: 9800, movements: 1 })
  })

  await t.test("исчезновение ссылки после списания требует сверки", async () => {
    const key = randomUUID()
    beforeActivation = async () => { await execute("DELETE FROM smartlinks WHERE id = 'deleted'") }
    const response = await payLink("deleted", key)
    assert.equal(response.status, 500)
    assert.equal((await state(key))?.state, "review")
    assert.equal((await state(key))?.status, "pending")
    assert.deepEqual(await balance(), { wallet_balance: 9600, movements: 2 })
  })

  // Один пустой звуковой кадр PCM stereo, 44.1 kHz.
  const wav = Buffer.from("524946462800000057415645666d7420100000000100020044ac000010b1020004001000646174610400000000000000", "hex")
  const upload = (key: string, amount = 500, coupon?: string) => {
    const body = new FormData()
    body.set("requestId", key)
    body.set("expectedAmountRub", String(amount))
    body.set("contactEmail", "owner@example.invalid")
    body.set("consentOfferLicense", "true")
    body.set("tracksCount", "1")
    if (coupon) {
      body.set("applyCoupon", "true")
      body.set("couponCode", coupon)
    }
    body.set("audio_0", new File([Uint8Array.from(wav)], "silence.wav"))
    return mastering(new NextRequest("https://example.invalid/", { method: "POST", headers: { cookie }, body }))
  }

  for (const due of [400, 0]) {
    await t.test("купон занят до оплаты мастеринга, к оплате " + due + " ₽", async () => {
      const key = randomUUID()
      const coupon = "OFF" + due
      await execute(`INSERT INTO cabinet_coupons(id,user_id,code,title,amount_off_rub,max_discount_rub,created_at)
        VALUES (?, 'owner', ?, 'Скидка', ?, 500, NOW())`, [coupon, coupon, 500 - due])
      const before = await balance()
      afterUploadLink = async () => {
        await execute("UPDATE cabinet_coupons SET used_at = NOW(), used_order_id = 'other' WHERE id = ?", [coupon])
      }
      const response = await upload(key, due, coupon)
      assert.equal(response.status, 400)
      assert.match((await response.json()).error, /Купон уже использован/)
      assert.equal((await state(key))?.status, "failed")
      assert.equal((await state(key))?.state, null)
      assert.equal((await queryOne("SELECT used_order_id FROM cabinet_coupons WHERE id = ?", [coupon]))?.used_order_id, "other")
      assert.deepEqual(await balance(), before)
      assert.deepEqual(await readdir(media), [])
      assert.equal(await queryOne("SELECT id FROM ai_mastering_uploads"), undefined)
    })
  }

  await t.test("отказ публикации до оплаты разрешает тот же запрос, успешный повтор сохраняет WAV", async () => {
    const key = randomUUID()
    afterUploadLink = async id => {
      const dir = path.join(media, ".incoming-" + id)
      await truncate(path.join(dir, (await readdir(dir))[0]), 0)
    }
    const before = await balance()
    assert.equal((await upload(key)).status, 500)
    assert.equal(await state(key), undefined)
    assert.deepEqual(await balance(), before)
    assert.deepEqual(await readdir(media), [])
    const response = await upload(key)
    assert.equal(response.status, 200)
    const { orderId } = await response.json()
    assert.equal((await state(key))?.state, "completed")
    assert.equal((await (await upload(key)).json()).orderId, orderId)
    assert.deepEqual(await balance(), { wallet_balance: 9100, movements: 3 })
    assert.deepEqual(await readdir(media), [orderId])
    assert.deepEqual(await readFile(path.join(media, orderId, "track-1.wav")), wav)
  })

  await t.test("обрыв после начала оплаты оставляет ключ и файлы до сверки", async () => {
    const key = randomUUID()
    const before = await balance()
    failAfterPublish = true
    assert.equal((await upload(key)).status, 500)
    assert.equal((await state(key))?.order_id, null)
    assert.equal((await upload(key)).status, 409)
    assert.deepEqual(await balance(), before)
    assert.equal((await readdir(media)).length, 2)
  })
  assert.equal(network.mock.callCount(), 0)
})
