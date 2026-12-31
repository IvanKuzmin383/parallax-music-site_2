import assert from "node:assert/strict"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { POST as businessMusic } from "../app/api/cabinet/payments/business-music/create/route"
import { POST as musicVideo } from "../app/api/cabinet/payments/music-video/create/route"
import { CABINET_SESSION_COOKIE, createCabinetSession } from "./cabinet-auth"
import { payOrderFromWallet } from "./cabinet-wallet-pay"
import { closePool, execute, getPool, queryOne } from "./database"
import { applyMigrations } from "./db"
import { fulfillPaidOrder } from "./fulfill-paid-order"
import { createOrder, getOrderById, updateOrderStatus } from "./orders"

test("Оплата размещений и видеоклипов в изолированной БД", async t => {
  const saved = process.env
  process.env = {
    NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    NEXT_PUBLIC_SITE_URL: "https://example.invalid",
  }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => { await closePool(); await db.close(); process.env = saved })
  let failedInsert = ""
  const run = async (sql: string, values: unknown[] = []) => {
    if (failedInsert && sql.includes("INSERT INTO " + failedInsert)) throw new Error("TEST_WRITE_FAILED")
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })
  t.mock.method(console, "log", () => {})
  await applyMigrations()
  await db.exec(`
    INSERT INTO cabinet_users(id, email, password_hash, created_at, telegram, artist_name, wallet_balance)
      VALUES ('owner', 'Owner@example.invalid', '-', NOW(), ' @real_contact ', 'Default', 100000);
    INSERT INTO releases(id, user_id, kind, title, artist_name, cover_path, status, created_at, updated_at)
      VALUES ('release', 'OWNER@example.invalid', 'single', 'Song', 'Artist', '', 'released', NOW(), NOW()),
             ('new-album', 'owner@example.invalid', 'album', 'New Album', 'Band', '', 'released', NOW(), NOW()),
             ('foreign', 'other@example.invalid', 'single', 'Other', 'Other', '', 'released', NOW(), NOW()),
             ('draft', 'owner@example.invalid', 'single', 'Draft', 'Artist', '', 'draft', NOW(), NOW());
    INSERT INTO albums(id, user_id, title, artist_name, cover_path, created_at, updated_at)
      VALUES ('album', 'owner@example.invalid', 'Album', 'Band', '', NOW(), NOW());
    INSERT INTO tracks(id, user_id, album_id, track_name, artist_name, genre, cover_path, audio_path,
                       status, created_at, updated_at)
      VALUES ('part', 'owner@example.invalid', 'album', 'Part', 'Artist', '-', '', '', 'released', NOW(), NOW()),
             ('part-2', 'owner@example.invalid', 'album', 'Part 2', 'Artist', '-', '', '', 'released', NOW(), NOW()),
             ('track', 'owner@example.invalid', NULL, 'Single', 'Solo', '-', '', '', 'released', NOW(), NOW()),
             ('other', 'other@example.invalid', NULL, 'Foreign', 'B', '-', '', '', 'released', NOW(), NOW());
    INSERT INTO tracks(id, user_id, release_id, track_name, artist_name, genre, cover_path, audio_path,
                       status, created_at, updated_at)
      VALUES ('new-1', 'owner@example.invalid', 'new-album', 'One', 'Group', '-', '', '', 'released', NOW(), NOW()),
             ('new-2', 'owner@example.invalid', 'new-album', 'Two', 'Group', '-', '', '', 'released', NOW(), NOW()),
             ('not-mine', 'other@example.invalid', 'new-album', 'Foreign', 'Other', '-', '', '', 'released', NOW(), NOW());
  `)
  const cookie = CABINET_SESSION_COOKIE + "=" + createCabinetSession("owner@example.invalid")
  const pay = (releaseId: string, fields: Record<string, unknown> = {}) => businessMusic(
    new NextRequest("https://example.invalid/", {
      method: "POST", headers: { cookie },
      body: JSON.stringify({
        releaseId, contentConfirmed: true, payFromBalance: true,
        expectedAmountRub: 5000, requestId: crypto.randomUUID(), ...fields,
      }),
    })
  )

  await t.test("чужой проект, черновик, трек внутри альбома и отсутствие подтверждения не создают заказ", async () => {
    for (const id of ["foreign", "other", "draft", "part"]) assert.equal((await pay(id)).status, 400)
    for (const id of ["album", "new-album"]) {
      assert.equal((await pay(id)).status, 400)
      assert.equal((await pay(id, { trackId: "track" })).status, 400)
      assert.equal((await pay(id, { trackId: "not-mine" })).status, 400)
    }
    assert.equal((await pay("release", { contentConfirmed: false })).status, 400)
    assert.equal(await queryOne("SELECT id FROM orders LIMIT 1"), undefined)
    assert.equal(await queryOne("SELECT id FROM cabinet_balance_transactions LIMIT 1"), undefined)
  })

  await t.test("потерянный ответ, одновременный повтор и другая сумма не удваивают оплату", async () => {
    const requestId = crypto.randomUUID()
    const [a, b] = await Promise.all([pay("release", { requestId }), pay("release", { requestId })])
    assert.ok([a, b].some(r => r.status === 200))
    assert.ok([a, b].every(r => r.status === 200 || r.status === 409))
    const { orderId } = await (a.ok ? a : b).json()
    assert.equal((await (await pay("release", { requestId })).json()).orderId, orderId)
    assert.equal((await pay("release", { requestId, comment: "Новый заказ" })).status, 409)
    assert.equal((await pay("release", { expectedAmountRub: 1 })).status, 400)
    assert.equal((await pay("release", { requestId: undefined })).status, 400)
    for (const table of ["orders", "publicka_placements", "cabinet_balance_transactions"]) {
      assert.equal((await queryOne(`SELECT COUNT(*)::int AS n FROM ${table}`))?.n, 1)
    }
  })

  await t.test("цена из админки и конкретный купон проверяются до списания", async () => {
    await execute("INSERT INTO service_prices(key, price_rub, updated_at) VALUES ('business_music', 3200, NOW())")
    assert.equal((await pay("release")).status, 400)
    await execute(`INSERT INTO cabinet_coupons(id,user_id,code,title,amount_off_rub,created_at)
      VALUES ('coupon','owner','MINE','Скидка',200,NOW()), ('other','owner','ANOTHER','Другая',200,NOW())`)
    const fields = { requestId: crypto.randomUUID(), applyCoupon: true, couponCode: "MINE", expectedAmountRub: 3000 }
    assert.equal((await pay("release", { ...fields, couponCode: "OLD" })).status, 400)
    assert.equal((await pay("release", { ...fields, couponCode: undefined })).status, 400)
    const result = await pay("release", fields)
    assert.equal(result.status, 200)
    const paid = await result.json()
    assert.equal((await (await pay("release", fields)).json()).orderId, paid.orderId)
    assert.equal((await pay("release", { ...fields, requestId: crypto.randomUUID() })).status, 400)
    assert.equal((await queryOne("SELECT used_order_id FROM cabinet_coupons WHERE id = 'coupon'"))?.used_order_id, paid.orderId)
    assert.equal((await queryOne("SELECT used_at FROM cabinet_coupons WHERE id = 'other'"))?.used_at, null)
    assert.equal(Number((await getOrderById(paid.orderId))?.totalAmount), 3000)
    const duplicate = await createOrder({
      orderType: "business_music", userId: "owner", tracksCount: 1, totalAmount: "3000.00",
      serviceDetails: { couponId: "coupon" },
    })
    const before = await queryOne("SELECT wallet_balance FROM cabinet_users WHERE id = 'owner'")
    assert.equal((await payOrderFromWallet(duplicate)).ok, false)
    assert.deepEqual(await queryOne("SELECT wallet_balance FROM cabinet_users WHERE id = 'owner'"), before)
    assert.equal(await queryOne("SELECT * FROM wallet_order_fulfillments WHERE order_id = ?", [duplicate.id]), undefined)
    await execute("DELETE FROM service_prices WHERE key = 'business_music'")
  })

  await t.test("каталог ищется по email, а оплата и размещение привязаны к ID кабинета", async () => {
    const result = await pay("release", { contactType: "telegram", contactValue: "@artist", trackTitle: "Fake" })
    assert.equal(result.status, 200)
    const { orderId } = await result.json()
    const order = await getOrderById(orderId)
    assert.ok(order?.orderType === "business_music" && order.status === "paid")
    assert.equal(order.contactTelegram, "@real_contact")
    assert.equal(order.contactEmail, "Owner@example.invalid")
    assert.equal(order.serviceDetails?.contactValue, "@real_contact")
    assert.equal(order.serviceDetails?.catalogSource, "release")
    assert.equal(order.serviceDetails?.releaseId, "release")
    assert.deepEqual(await queryOne("SELECT user_id, artist, title FROM publicka_placements WHERE order_id = ?", [orderId]),
      { user_id: "owner", artist: "Artist", title: "Artist - Song" })
  })

  await t.test("одна выбранная композиция из нового или старого каталога, без Telegram контакт берётся из почты", async () => {
    await execute("UPDATE cabinet_users SET telegram = NULL WHERE id = 'owner'")
    for (const [id, trackId, source, title] of [
      ["album", "part-2", "album", "Artist - Part 2"],
      ["track", "track", "track", "Solo - Single"],
      ["new-album", "new-2", "release", "Group - Two"],
    ]) {
      const { orderId } = await (await pay(id, id === "track" ? {} : { trackId })).json()
      const order = await getOrderById(orderId)
      assert.ok(order?.orderType === "business_music" && order.status === "paid")
      assert.equal(order.contactTelegram, undefined)
      assert.equal(order.serviceDetails?.contactType, "email")
      assert.equal(order.serviceDetails?.contactValue, "Owner@example.invalid")
      assert.equal(order.tracksCount, 1)
      assert.equal(order.serviceDetails?.catalogSource, source)
      assert.equal(order.serviceDetails?.trackTitle, title)
      assert.equal(order.serviceDetails?.trackId, trackId)
      assert.equal(order.serviceDetails?.contentConfirmed, true)
      assert.equal((await queryOne("SELECT track_id FROM publicka_placements WHERE order_id = ?", [orderId]))?.track_id, trackId)
    }
  })

  await t.test("для проверенного кабинета видеоклип создаётся с актуальным контактом профиля", async () => {
    await execute("UPDATE cabinet_users SET telegram = '@new_contact', kyc_status = 'verified' WHERE id = 'owner'")
    const result = await musicVideo(new NextRequest("https://example.invalid/", {
      method: "POST", headers: { cookie },
      body: JSON.stringify({
        trackTitle: "Clip", fileUrl: "https://files.invalid/v", comment: "Описание",
        releaseDate: "2027-03-01", previewTimecodeSec: 0, payFromBalance: true,
        expectedAmountRub: 600, requestId: crypto.randomUUID(),
      }),
    }))
    assert.equal(result.status, 200)
    const { orderId } = await result.json()
    const order = await getOrderById(orderId)
    assert.ok(order?.orderType === "music_video" && order.status === "paid")
    assert.equal(order.contactTelegram, "@new_contact")
    assert.equal(order.serviceDetails?.contactValue, "@new_contact")
    assert.equal((await queryOne("SELECT user_id FROM video_clips WHERE order_id = ?", [orderId]))?.user_id, "owner")
  })

  const makeOrder = (orderType: "music_video" | "business_music") => createOrder({
    orderType, userId: "owner", tracksCount: 1, totalAmount: "100.00",
    serviceDetails: { trackTitle: "Video", fileUrl: "https://files.invalid/v", previewTimecodeSec: 0 },
  })
  await t.test("карточка другого пользователя не считается исполнением заказа", async () => {
    for (const [table, orderType] of [["video_clips", "music_video"], ["publicka_placements", "business_music"]] as const) {
      const order = await makeOrder(orderType)
      await execute(`INSERT INTO ${table}(id, user_id, title, artist, order_id, created_at, updated_at)
        VALUES ('foreign', 'other', 'Other', 'Artist', ?, NOW(), NOW())`, [order.id])
      await assert.rejects(fulfillPaidOrder({
        order, paymentId: "conflict-" + order.id, paidAt: new Date().toISOString(),
      }), /ORDER_CONFLICT/)
      assert.equal((await queryOne(`SELECT user_id FROM ${table} WHERE order_id = ?`, [order.id]))?.user_id, "other")
    }
  })

  for (const table of ["publicka_placements", "video_clips", "service_fulfillments"]) {
    await t.test(`сбой записи ${table} сохраняет оплату и блокирует повтор до сверки`, async probe => {
      probe.mock.method(console, "error", () => {})
      const order = await makeOrder(table === "publicka_placements" ? "business_music" : "music_video")
      failedInsert = table
      const first = await payOrderFromWallet(order)
      failedInsert = ""
      assert.ok(!first.ok && first.status === 500)
      assert.equal((await getOrderById(order.id))?.status, "paid")
      assert.equal((await queryOne("SELECT state FROM wallet_order_fulfillments WHERE order_id = ?", [order.id]))?.state, "review")
      const retry = await payOrderFromWallet(order)
      assert.ok(!retry.ok && retry.status === 409)
      assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM cabinet_balance_transactions WHERE operation_key = ?", [order.id]))?.n, 1)
      assert.equal(await queryOne(`SELECT order_id FROM ${table} WHERE order_id = ?`, [order.id]), undefined)
    })
  }

  await t.test("повтор уведомления сохраняет клип и не заменяет платёж", async () => {
    const order = await makeOrder("music_video")
    const params = { order, paymentId: "video", paidAt: new Date().toISOString() }
    await Promise.all([fulfillPaidOrder(params), fulfillPaidOrder(params)])
    await assert.rejects(fulfillPaidOrder({ ...params, paymentId: "different" }), /CATALOG_PAYMENT_CONFLICT/)
    assert.deepEqual(await queryOne("SELECT user_id, file_url, preview_timecode_sec FROM video_clips WHERE order_id = ?", [order.id]),
      { user_id: "owner", file_url: "https://files.invalid/v", preview_timecode_sec: 0 })
    assert.equal((await getOrderById(order.id))?.paymentId, "video")
  })

  await t.test("старый обработчик по умолчанию закрыт, при включении сверяет привязанный платёж", async () => {
    const { POST: legacyWebhook } = await import("../app/api/payments/webhook/route")
    const order = await makeOrder("business_music")
    const webhook = () => legacyWebhook(new NextRequest("https://example.invalid/", {
      method: "POST", body: JSON.stringify({ event: "payment.succeeded", object: {
        id: "legacy", amount: { value: "100.00" }, metadata: { orderId: order.id },
      } }),
    }))
    assert.equal((await webhook()).status, 400)
    await updateOrderStatus(order.id, "pending", { paymentId: "legacy" })
    assert.equal((await webhook()).status, 409)
    assert.equal((await getOrderById(order.id))?.status, "pending")
    assert.equal(network.mock.callCount(), 0)

    process.env.YOOKASSA_LEGACY_CATALOG_ENABLED = "1"
    process.env.YOOKASSA_SHOP_ID = "test"
    process.env.YOOKASSA_SECRET_KEY = "test"
    const payment = {
      id: "legacy", status: "succeeded", amount: { value: "100.00", currency: "RUB" },
      metadata: { orderId: "wrong" },
    }
    network.mock.mockImplementation(async () => Response.json(payment))
    assert.equal((await webhook()).status, 400)
    assert.equal((await getOrderById(order.id))?.status, "pending")
    payment.metadata.orderId = order.id
    assert.equal((await webhook()).status, 200)
    assert.equal((await webhook()).status, 200)
    assert.equal(network.mock.callCount(), 2)
    assert.equal((await getOrderById(order.id))?.status, "paid")
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM publicka_placements WHERE order_id = ?", [order.id]))?.n, 1)
  })
})
