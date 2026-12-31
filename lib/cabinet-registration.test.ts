import assert from "node:assert/strict"
import { Socket } from "node:net"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { CABINET_SESSION_COOKIE, getCabinetSession } from "./cabinet-auth"
import { closePool, execute, getPool, queryOne } from "./database"
import { applyMigrations } from "./db"
import {
  consumeEmailVerificationCode, countEmailVerificationSendsLastHour, createEmailVerificationCode,
} from "./email-verification"
import { createPasswordResetToken } from "./password-reset-tokens"
import { upsertPendingSubscriptionAutopay } from "./pending-subscription-autopay"

const request = (body: object) => new NextRequest("https://example.invalid/", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
})
const password = "test-password"
const invalidCode = (code: string) => code === "000000" ? "999999" : "000000"

test("Регистрация и восстановление доступа без внешних отправок", async t => {
  const saved = process.env
  process.env = {
    NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated", EMAIL_VERIFICATION_DEV_BYPASS: "1",
  }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => { await closePool(); await db.close(); process.env = saved })
  let fault = ""
  const run = async (sql: string, values: unknown[] = []) => {
    if (fault && sql.includes(fault)) throw new Error("TEST_FAILURE")
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  const network = t.mock.method(globalThis, "fetch", () => assert.fail("Сеть в тесте отключена"))
  const sockets = t.mock.method(Socket.prototype, "connect", () => assert.fail("Сеть в тесте отключена"))
  t.mock.method(console, "log", () => {})
  await applyMigrations()

  const { POST: send } = await import("../app/api/cabinet/register/send-code/route")
  const { POST: register } = await import("../app/api/cabinet/register/route")
  const { POST: login } = await import("../app/api/cabinet/auth/route")
  const { POST: reset } = await import("../app/api/cabinet/reset-password/route")
  const complete = (email: string, emailCode: string) => register(request({
    email, password, emailCode, artistName: "Artist",
    consentPersonalData: true, consentPrivacyPolicy: true, consentTermsOfUse: true,
  }))
  const issue = async (email: string) => {
    const result = await createEmailVerificationCode(email)
    assert.ok(result.ok)
    return result.code
  }
  const account = (email: string) => queryOne("SELECT * FROM cabinet_users WHERE email = ?", [email])

  await t.test("флаг разработки не позволяет зарегистрироваться без кода", async () => {
    const email = "local@example.invalid"
    for (const NODE_ENV of ["production", "test"] as const) {
      process.env = { ...process.env, NODE_ENV }
      assert.equal((await send(request({ email }))).status, 503)
      assert.equal((await complete(email, "123456")).status, 400)
      assert.equal(await account(email), undefined)
    }
    process.env = { ...process.env, NODE_ENV: "development" }
    const { devCode } = await (await send(request({ email }))).json()
    assert.match(devCode, /^\d{6}$/)
    assert.equal((await complete(email, invalidCode(devCode))).status, 400)
    assert.equal((await complete(email, devCode)).status, 201)
    process.env = { ...process.env, NODE_ENV: "test" }
    assert.equal((await login(request({ email, password }))).status, 200)
  })

  await t.test("пауза и пять отправок в скользящем часе сохраняются после использования и замены", async () => {
    const email = "quota@example.invalid"
    const first = await issue(email)
    assert.deepEqual(await consumeEmailVerificationCode(email, first), { ok: true })
    const quick = await createEmailVerificationCode(email.toUpperCase())
    assert.ok(!quick.ok && quick.error === "cooldown")
    for (let n = 2; n <= 5; n++) {
      await execute("UPDATE email_verification_sends SET created_at = created_at - INTERVAL '2 minutes' WHERE email = ?", [email])
      await issue(email)
    }
    assert.equal(await countEmailVerificationSendsLastHour(email.toUpperCase()), 5)
    const denied = await createEmailVerificationCode(email)
    assert.ok(!denied.ok && denied.error === "rate_limited" && denied.retryAfterSec! < 3600)
    await execute("UPDATE email_verification_sends SET created_at = created_at - INTERVAL '53 minutes' WHERE email = ?", [email])
    assert.equal(await countEmailVerificationSendsLastHour(email), 4)
    await issue(email)
    assert.equal(await countEmailVerificationSendsLastHour(email), 5)
  })

  await t.test("пять неверных попыток, истечение и однократное применение", async () => {
    const email = "attempts@example.invalid"
    const code = await issue(email)
    for (let n = 1; n <= 5; n++) {
      const response = await complete(email, invalidCode(code))
      assert.equal(response.status, 400)
      if (n === 5) assert.match((await response.json()).error, /Слишком много/)
    }
    assert.equal((await complete(email, code)).status, 400)
    const expired = "expired@example.invalid"
    const old = await issue(expired)
    await execute("UPDATE email_verification_codes SET expires_at = NOW() WHERE email = ?", [expired])
    assert.deepEqual(await consumeEmailVerificationCode(expired, old), { ok: false, error: "expired" })
    const single = "single@example.invalid"
    const valid = await issue(single)
    assert.ok((await consumeEmailVerificationCode(single, valid)).ok)
    assert.equal((await consumeEmailVerificationCode(single, valid)).ok, false)
  })

  await t.test("после сбоя выдачи Fix код остаётся рабочим, повтор не дублирует треки", async probe => {
    probe.mock.method(console, "error", () => {})
    const email = "fix@example.invalid"
    const code = await issue(email)
    await db.exec(`
      INSERT INTO orders (id, order_type, status, created_at, paid_at, user_email, total_amount, tracks_count, fix_fulfillment_state)
        VALUES ('pack', 'fix_pack', 'paid', NOW(), NOW(), 'FIX@example.invalid', '2500.00', 5, 'pending_registration');
      INSERT INTO pending_fix_credits(email, order_id, tracks_count, created_at) VALUES ('fix@example.invalid', 'pack', 5, NOW());
    `)
    fault = "purchased_tracks_balance = COALESCE"
    assert.equal((await complete(email, code)).status, 500)
    fault = ""
    assert.equal(await account(email), undefined)
    assert.equal((await queryOne("SELECT user_id FROM orders WHERE id = 'pack'"))?.user_id, null)
    assert.equal((await complete(email, code)).status, 201)
    assert.equal((await complete(email, code)).status, 400)
    assert.equal((await account(email))?.purchased_tracks_balance, 5)
    assert.equal(await queryOne("SELECT id FROM pending_fix_credits WHERE order_id = 'pack'"), undefined)
  })

  await t.test("подписка, слот и отложенное продление восстанавливаются вместе, старые чужие заказы пропускаются", async probe => {
    probe.mock.method(console, "error", () => {})
    const email = "sub@example.invalid"
    const code = await issue(email)
    await db.exec(`
      INSERT INTO cabinet_user_deletions(id, email, deleted_at) VALUES ('deleted', 'sub@example.invalid', NOW() - INTERVAL '1 day');
      INSERT INTO orders(id, order_type, status, created_at, paid_at, user_email, user_id, total_amount, plan_id, period, periods_count)
      VALUES ('before', 'subscription', 'paid', NOW(), NOW() - INTERVAL '2 days', 'sub@example.invalid', NULL, '390.00', 'start', 'month', 1),
             ('bound', 'subscription', 'paid', NOW(), NOW(), 'sub@example.invalid', 'another', '390.00', 'start', 'month', 1),
             ('sub', 'subscription', 'paid', NOW(), NOW(), 'SUB@example.invalid', NULL, '390.00', 'start', 'month', 1)
    `)
    await upsertPendingSubscriptionAutopay({ email, tbankRebillId: "test", planId: "start", period: "month", periodsCount: 1 })
    fault = "DELETE FROM pending_subscription_autopay"
    assert.equal((await complete(email, code)).status, 500)
    fault = ""
    assert.equal(await account(email), undefined)
    assert.equal(await queryOne("SELECT id FROM cabinet_user_artist_subscriptions"), undefined)
    assert.equal((await queryOne("SELECT user_id FROM orders WHERE id = 'sub'"))?.user_id, null)
    assert.equal((await complete(email, code)).status, 201)
    assert.equal((await complete(email, code)).status, 400)
    const user = await account(email)
    assert.ok(user?.autopay_enabled && user.primary_artist_slot_id)
    assert.equal(user.subscription_name, "Start")
    assert.equal((await queryOne("SELECT user_id FROM orders WHERE id = 'sub'"))?.user_id, user.id)
    assert.equal((await queryOne("SELECT user_id FROM orders WHERE id = 'bound'"))?.user_id, "another")
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM cabinet_user_artist_subscriptions WHERE user_id = ?", [user.id]))?.n, 1)
    assert.equal(await queryOne("SELECT email FROM pending_subscription_autopay WHERE email = ?", [email]), undefined)
  })

  await t.test("конфликт оплаченных Fix и подписки остаётся на ручной сверке", async () => {
    const email = "conflict@example.invalid"
    await db.exec(`
      INSERT INTO orders (id, order_type, status, created_at, paid_at, user_email, total_amount, plan_id, tracks_count)
        VALUES ('conflict-pack', 'fix_pack', 'paid', NOW(), NOW(), 'conflict@example.invalid', '2500.00', NULL, 5),
               ('conflict-sub', 'subscription', 'paid', NOW(), NOW(), 'conflict@example.invalid', '390.00', 'start', NULL)
    `)
    const response = await complete(email, await issue(email))
    assert.equal(response.status, 403)
    assert.equal((await response.json()).code, "PAYMENT_CONFLICT")
    assert.equal(await account(email), undefined)
  })

  await t.test("восстановление пароля откатывается при сбое, успех гасит старые ссылки и сессии", async () => {
    const email = "local@example.invalid"
    const user = await account(email)
    assert.ok(user)
    const loggedIn = await login(request({ email, password }))
    assert.equal(loggedIn.status, 200)
    const session = loggedIn.cookies.get(CABINET_SESSION_COOKIE)?.value
    assert.ok(session)
    assert.ok(getCabinetSession(session))
    const token = await createPasswordResetToken(user.id, email)
    const another = await createPasswordResetToken(user.id, email)
    const newPassword = "new-password"
    const change = (token: string) => reset(request({ token, newPassword }))
    fault = "UPDATE cabinet_users SET password_hash"
    assert.equal((await change(token)).status, 500)
    fault = ""
    assert.ok(getCabinetSession(session))
    assert.equal((await change(token)).status, 200)
    assert.equal(getCabinetSession(session), null)
    assert.equal((await change(token)).status, 400)
    assert.equal((await change(another)).status, 400)
    assert.equal((await login(request({ email, password }))).status, 401)
    assert.equal((await login(request({ email, password: newPassword }))).status, 200)
  })
  assert.equal(network.mock.callCount(), 0)
  assert.equal(sockets.mock.callCount(), 0)
})
