import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { EventEmitter } from "node:events"
import https from "node:https"
import { Socket } from "node:net"
import { Readable } from "node:stream"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } from "./cabinet-auth"
import { closePool, getPool } from "./database"
import { applyMigrations } from "./db"

// Включает стейдж-ветку вебхука. Все сетевые вызовы заблокированы ниже.
const site = "https://radioy.ru"
const consents = {
  consentPublicOffer: true, consentTermsOfUse: true, consentPersonalData: true, consentPrivacyPolicy: true,
}
const other = {
  email: "other@example.invalid", userId: "other",
  fromCabinet: true, returnPath: "/cabinet/subscription?orderId=other&buy=fix",
}
const subscription = { ...consents, planId: "start", period: "month", periodsCount: 1, enableRecurrent: false }
const legacySubscription = { ...subscription, ...other }
const fix = { ...consents, ...other, tracksCount: 2, consentOfferLicense: true, payMethod: "card" }

function request(path: string, body: unknown, token?: string) {
  return new NextRequest(site + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Cookie: CABINET_SESSION_COOKIE + "=" + token } : {}),
    },
    body: JSON.stringify(body),
  })
}

test("Оплата подписки и Fix доступна только через кабинет", async t => {
  const saved = process.env
  t.after(() => { process.env = saved })
  process.env = {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    NEXT_PUBLIC_SITE_URL: site,
    TBANK_API_URL: "https://bank.example.invalid/v2",
    TBANK_TERMINAL_KEY: "fixture-terminal",
    TBANK_PASSWORD: "fixture-password",
  }

  const db = await PGlite.create({ extensions: { citext } })
  const email = "owner@example.invalid"
  const session = createCabinetSession(email)
  t.after(async () => {
    destroyCabinetSession(session)
    await closePool()
    await db.close()
  })
  let refundsUnavailable = false
  const run = async (sql: string, values: unknown[] = []) => {
    if (refundsUnavailable && sql.includes("INSERT INTO stage_conversion_refunds")) {
      throw new Error("refunds unavailable")
    }
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  const queries = t.mock.method(pool, "query", run)
  const connections = t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  const blocked = () => assert.fail("Сеть в тесте отключена")
  const sockets = t.mock.method(Socket.prototype, "connect", blocked)
  const fetchCalls = t.mock.method(globalThis, "fetch", blocked)
  await applyMigrations()
  await db.query(
    `INSERT INTO cabinet_users(id, email, password_hash, created_at, is_disabled) VALUES
      ($1, $2, '-', NOW(), FALSE), ('owner', $3, '-', NOW(), FALSE), ('blocked', 'blocked@example.invalid', '-', NOW(), TRUE)`,
    [other.userId, other.email, email]
  )

  const bank: Array<{
    OrderId: string
    DATA: { email: string }
    Receipt: { Email: string }
    SuccessURL: string
    FailURL: string
  }> = []
  const transport = t.mock.method(https, "request", (options: https.RequestOptions, respond: (response: Readable) => void) => {
    assert.equal(options.hostname, "bank.example.invalid")
    assert.equal(options.path, "/v2/Init")
    assert.equal(options.method, "POST")
    let content = ""
    return Object.assign(new EventEmitter(), {
      setTimeout() {},
      write(data: string) { content += data },
      end() {
        bank.push(JSON.parse(content))
        const reply = {
          Success: true, ErrorCode: "0", PaymentId: String(bank.length), PaymentURL: "https://bank.example.invalid/" + bank.length,
        }
        respond(Object.assign(Readable.from([Buffer.from(JSON.stringify(reply))]), { statusCode: 200 }))
      },
    })
  })

  // Банковский клиент читает адрес API при импорте.
  const { POST: subscribe } = await import("../app/api/payments/create/route")
  const { POST: publicFix } = await import("../app/api/payments/fix/create/route")
  const { POST: cabinetFix } = await import("../app/api/cabinet/payments/fix-pack/create/route")
  const { POST: legacyFix } = await import("../app/api/cabinet/payments/tracks/create/route")
  const subscriptionPath = "/api/payments/create"
  const publicFixPath = "/api/payments/fix/create"
  const cabinetFixPath = "/api/cabinet/payments/fix-pack/create"
  const sqlCalls = () => queries.mock.callCount() + connections.mock.callCount()

  await t.test("Без сессии или с неверной cookie все четыре маршрута возвращают 401 до обращения к БД и банку", async () => {
    const before = sqlCalls()
    for (const [path, post, body] of [
      [subscriptionPath, subscribe, legacySubscription],
      [publicFixPath, publicFix, fix],
      [cabinetFixPath, cabinetFix, fix],
      ["/api/cabinet/payments/tracks/create", legacyFix, fix],
    ] as const) {
      for (const token of [undefined, "invalid"]) {
        assert.equal((await post(request(path, body, token))).status, 401, path)
      }
    }
    assert.equal(sqlCalls(), before)
    assert.equal(transport.mock.callCount(), 0)
  })

  await t.test("Сессия отсутствующего или отключённого пользователя не даёт оформить подписку", async sub => {
    for (const address of ["missing@example.invalid", "blocked@example.invalid"]) {
      const token = createCabinetSession(address)
      sub.after(() => destroyCabinetSession(token))
      assert.equal((await subscribe(request(subscriptionPath, legacySubscription, token))).status, 401, address)
    }
    assert.deepEqual((await db.query("SELECT id FROM orders")).rows, [])
    assert.equal(transport.mock.callCount(), 0)
  })

  await t.test("Закрытая форма Fix возвращает 410 даже с сессией без обращения к БД и банку", async () => {
    const before = sqlCalls()
    assert.equal((await publicFix(request(publicFixPath, fix, session))).status, 410)
    assert.equal(sqlCalls(), before)
    assert.equal(transport.mock.callCount(), 0)
  })

  await t.test("Открытие кабинета не заменяет согласие на покупку", async () => {
    const plan = request(subscriptionPath, { ...subscription, consentPublicOffer: false }, session)
    const pack = request(cabinetFixPath, { ...fix, consentOfferLicense: false }, session)
    assert.equal((await subscribe(plan)).status, 400)
    assert.equal((await cabinetFix(pack)).status, 400)
    assert.deepEqual((await db.query("SELECT id FROM orders")).rows, [])
    assert.equal(transport.mock.callCount(), 0)
  })

  await t.test("Fix без корректного способа оплаты не создаёт заказ и не списывает деньги", async () => {
    await db.exec("UPDATE cabinet_users SET wallet_balance = 2000 WHERE id = 'owner'")
    for (const payMethod of [undefined, null, "", "cash", "CARD", true, ["wallet"]]) {
      const result = await cabinetFix(request(cabinetFixPath, { ...fix, payMethod }, session))
      assert.equal(result.status, 400)
      assert.equal((await result.json()).code, "invalid_pay_method")
    }
    assert.deepEqual((await db.query("SELECT id FROM orders")).rows, [])
    assert.deepEqual((await db.query("SELECT id FROM cabinet_balance_transactions")).rows, [])
    assert.deepEqual((await db.query("SELECT wallet_balance::int FROM cabinet_users WHERE id = 'owner'")).rows,
      [{ wallet_balance: 2000 }])
    assert.equal(transport.mock.callCount(), 0)
  })

  await t.test("Кабинетный Fix сохраняет количество и оформляет заказ на владельца сессии", async () => {
    const result = await cabinetFix(request(cabinetFixPath, { ...fix, tracksCount: 8 }, session))
    assert.equal(result.status, 200)
    const { orderId } = await result.json()
    const order = await db.query("SELECT user_id, user_email, order_type, tracks_count FROM orders WHERE id = $1", [orderId])
    assert.deepEqual(order.rows, [{ user_id: "owner", user_email: email, order_type: "fix_pack", tracks_count: 8 }])
    assert.equal(bank.length, 1)
    assert.equal(bank[0].Receipt.Email, email)
    assert.equal(bank[0].SuccessURL, site + "/cabinet/subscription?payment=return&orderId=" + orderId + "&fix=1")
    assert.equal(bank[0].FailURL, site + "/cabinet/subscription?payment=fail&orderId=" + orderId + "&fix=1")
  })

  for (const [name, body] of [
    ["В запросе указаны чужой email, userId и внешний URL", {
      ...legacySubscription, fromCabinet: false, returnPath: "https://other.example.invalid/pay/start",
    }],
    ["Кабинет передаёт только параметры подписки и согласия", subscription],
  ] as const) {
    await t.test(name + " - заказ и чек принадлежат владельцу сессии, оба возврата ведут в кабинет", async () => {
      const before = bank.length
      const result = await subscribe(request(subscriptionPath, body, session))
      assert.equal(result.status, 200)
      const { orderId, confirmationUrl } = await result.json()
      assert.ok(orderId)
      assert.equal(bank.length, before + 1)
      assert.equal(confirmationUrl, "https://bank.example.invalid/" + bank.length)
      const order = await db.query("SELECT user_id, user_email, payment_id, status FROM orders WHERE id = $1", [orderId])
      assert.deepEqual(order.rows, [
        { user_id: "owner", user_email: email, payment_id: String(bank.length), status: "pending" },
      ])
      const init = bank[before]
      assert.equal(init.OrderId, orderId)
      assert.equal(init.DATA.email, email)
      assert.equal(init.Receipt.Email, email)
      assert.equal(init.SuccessURL, site + "/cabinet/subscription?payment=return&orderId=" + orderId)
      assert.equal(init.FailURL, site + "/cabinet/subscription?payment=fail&orderId=" + orderId)
    })
  }
  await t.test("Отказ по заказу сохраняется до записи возврата и не мешает её повтору", async () => {
    const { POST: notify } = await import("../app/api/payments/tbank/webhook/route")
    const { buildTbankToken } = await import("./tbank-acquiring")
    for (const Status of ["CANCELED", "REVERSED"]) {
      const created = await cabinetFix(request(cabinetFixPath, fix, session))
      assert.equal(created.status, 200)
      const { orderId, paymentId } = await created.json()
      const fields = {
        TerminalKey: "fixture-terminal", OrderId: orderId, PaymentId: paymentId, Amount: 100000, Status, Success: true,
      }
      const event = () => notify(request("/api/payments/tbank/webhook", {
        ...fields, Token: buildTbankToken(fields, "fixture-password"),
      }))
      refundsUnavailable = true
      await assert.rejects(event(), /refunds unavailable/)
      refundsUnavailable = false
      assert.deepEqual((await db.query("SELECT status FROM orders WHERE id = $1", [orderId])).rows, [{ status: "failed" }])
      assert.equal((await event()).status, 200)
      assert.equal((await event()).status, 200)
      const refunds = await db.query("SELECT payment_id FROM stage_conversion_refunds WHERE order_id = $1", [orderId])
      assert.deepEqual(refunds.rows, [{ payment_id: paymentId }])
    }
  })

  await t.test("Повтор Fix с баланса возвращает прежний заказ без нового списания, выдачи и обращения к банку", async () => {
    const before = transport.mock.callCount()
    await db.exec("UPDATE cabinet_users SET wallet_balance = 2000 WHERE id = 'owner'")
    const payload = { ...fix, payMethod: "wallet", requestId: randomUUID(), expectedAmountRub: 1000 }
    const pay = (body = payload) => cabinetFix(request(cabinetFixPath, body, session))
    const stale = await pay({ ...payload, expectedAmountRub: 900 })
    assert.equal(stale.status, 400)
    assert.deepEqual((await db.query("SELECT request_id FROM wallet_checkout_requests")).rows, [])
    // Ошибка записи заказа не блокирует повтор с тем же ключом.
    await db.exec("ALTER TABLE orders ADD CONSTRAINT qa_order_failure CHECK (false) NOT VALID")
    await assert.rejects(pay(), /qa_order_failure/)
    await db.exec("ALTER TABLE orders DROP CONSTRAINT qa_order_failure")
    assert.deepEqual((await db.query("SELECT request_id FROM wallet_checkout_requests")).rows, [])
    const attempts = await Promise.all([pay(), pay()])
    const result = attempts.find(r => r.status === 200)
    assert.ok(result)
    const paid = await result.json()
    assert.equal(paid.paid, true)
    const simultaneous = attempts.find(r => r !== result)!
    if (simultaneous.status === 200) assert.deepEqual(await simultaneous.json(), paid)
    else assert.equal(simultaneous.status, 409)
    assert.deepEqual(await (await pay()).json(), paid)
    assert.equal((await pay({ ...payload, tracksCount: 3, expectedAmountRub: 1500 })).status, 409)
    const user = await db.query("SELECT wallet_balance::int, purchased_tracks_balance FROM cabinet_users WHERE id = 'owner'")
    assert.deepEqual(user.rows, [{ wallet_balance: 1000, purchased_tracks_balance: 2 }])
    assert.deepEqual((await db.query("SELECT order_id FROM wallet_checkout_requests")).rows, [{ order_id: paid.orderId }])
    assert.deepEqual((await db.query("SELECT id FROM orders WHERE payment_id LIKE 'wallet:%'")).rows, [{ id: paid.orderId }])
    assert.equal((await db.query("SELECT id FROM cabinet_balance_transactions WHERE user_id='owner'")).rows.length, 1)
    assert.equal(transport.mock.callCount(), before)
  })

  await t.test("Старый кабинет повторно получает результат первого пакета и докупки по своей цене", async sub => {
    const before = transport.mock.callCount()
    const address = "older@example.invalid"
    await db.query(`INSERT INTO cabinet_users(id, email, password_hash, created_at, wallet_balance)
      VALUES ('older', $1, '-', '2026-02-01', 3000)`, [address])
    const token = createCabinetSession(address)
    sub.after(() => destroyCabinetSession(token))
    const first = { tracksCount: 2, consentOfferLicense: true, payMethod: "wallet", requestId: randomUUID(), expectedAmountRub: 1000 }
    const buy = (body = first) => cabinetFix(request(cabinetFixPath, body, token))
    const pack = await (await buy()).json()
    assert.equal(pack.paid, true)
    assert.deepEqual(await (await buy()).json(), pack)
    assert.equal((await buy({ ...first, requestId: randomUUID() })).status, 403)
    const topup = { tracksCount: 2, consentOfferLicense: true, requestId: randomUUID(), expectedAmountRub: 600 }
    const add = (body = topup) => legacyFix(request("/api/cabinet/payments/tracks/create", body, token))
    assert.equal((await legacyFix(request("/api/cabinet/payments/tracks/create", { ...topup, payMethod: "card" }, token))).status, 400)
    assert.equal((await add({ ...topup, expectedAmountRub: 800 })).status, 400)
    const extra = await (await add()).json()
    assert.equal(extra.paid, true)
    assert.notEqual(extra.orderId, pack.orderId)
    assert.deepEqual(await (await add()).json(), extra)
    assert.equal((await add({ ...topup, tracksCount: 3, expectedAmountRub: 900 })).status, 409)
    const user = await db.query("SELECT wallet_balance::int, purchased_tracks_balance FROM cabinet_users WHERE id='older'")
    assert.deepEqual(user.rows, [{ wallet_balance: 1400, purchased_tracks_balance: 4 }])
    assert.equal((await db.query("SELECT id FROM orders WHERE user_id='older'")).rows.length, 2)
    assert.equal((await db.query("SELECT id FROM cabinet_balance_transactions WHERE user_id='older'")).rows.length, 2)
    assert.equal(transport.mock.callCount(), before)
  })
  await t.test("Две разные одновременные докупки сохраняют оба начисления треков", async () => {
    const { updateCabinetUserPurchasedTracks } = await import("./cabinet-users")
    await db.exec(`INSERT INTO cabinet_users(id, email, password_hash, created_at, subscription_name)
      VALUES ('credits', 'credits@example.invalid', '-', '2026-02-01', 'Fix')`)
    await Promise.all([updateCabinetUserPurchasedTracks("credits", 2), updateCabinetUserPurchasedTracks("credits", 3)])
    const credits = await db.query("SELECT purchased_tracks_balance FROM cabinet_users WHERE id='credits'")
    assert.deepEqual(credits.rows, [{ purchased_tracks_balance: 5 }])
  })
  await t.test("При нескольких слотах выбор обязателен, дополнительный нельзя привязать к карте", async () => {
    await db.exec(`UPDATE cabinet_users SET subscription_name='Start' WHERE id='owner';
      INSERT INTO cabinet_user_artist_subscriptions
        (id,user_id,artist_name,subscription_name,subscription_expires_at,created_at,updated_at)
      VALUES ('main','owner','A','Start','2027-01-31',NOW()-INTERVAL '1 day',NOW()),
             ('extra','owner','B','Pro','2027-02-10',NOW(),NOW()),
             ('foreign','other','C','Start','2027-03-15',NOW(),NOW())`)
    const { GET: readUser } = await import("../app/api/cabinet/user/route")
    const view = await readUser(new NextRequest(site + "/api/cabinet/user", {
      headers: { cookie: CABINET_SESSION_COOKIE + "=" + session },
    }))
    const { user } = await view.json()
    assert.equal(user.primaryArtistSlotId, "main")
    assert.deepEqual(user.artistSubscriptions.map((s: { id: string }) => s.id), ["main", "extra"])
    const before = bank.length
    for (const invalid of [{}, { slotId: "foreign" }, { slotId: "  " }, { slotId: "missing" },
      { slotId: "extra", purchaseIntent: "extra_slot" }, { slotId: "extra", planId: "label" }]) {
      const result = await subscribe(request(subscriptionPath, { ...subscription, ...invalid }, session))
      assert.equal(result.status, 400)
    }
    assert.equal(bank.length, before)
    const result = await subscribe(request(subscriptionPath, {
      ...subscription, slotId: "extra", planId: "pro", enableRecurrent: true,
    }, session))
    assert.equal(result.status, 200)
    const { orderId } = await result.json()
    const order = await db.query("SELECT service_details_json,autopay_requested FROM orders WHERE id=$1", [orderId])
    assert.deepEqual(order.rows, [{
      service_details_json: JSON.stringify({ slotId: "extra", primarySlotId: "main" }), autopay_requested: false,
    }])
    assert.equal(bank.length, before + 1)
    assert.ok(!("Recurrent" in bank[before]))
    // Удаление основного до подтверждения не переносит его роль на оставшийся слот.
    await db.exec("DELETE FROM cabinet_user_artist_subscriptions WHERE id='main'")
    const { getOrderById } = await import("./orders")
    const { fulfillSubscriptionOrder } = await import("./fulfill-subscription-order")
    const selected = await getOrderById(orderId)
    assert.ok(selected?.orderType === "subscription" && selected.paymentId)
    await fulfillSubscriptionOrder({ order: selected, paymentId: selected.paymentId, paidAt: "2027-01-15T12:00:00Z" })
    assert.equal((await getOrderById(orderId))?.status, "pending")
    const profile = await db.query("SELECT subscription_name,primary_artist_slot_id FROM cabinet_users WHERE id='owner'")
    assert.deepEqual(profile.rows, [{ subscription_name: "Start", primary_artist_slot_id: null }])
  })
  assert.equal(fetchCalls.mock.callCount() + sockets.mock.callCount(), 0)
})
