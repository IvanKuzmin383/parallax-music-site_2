import assert from "node:assert/strict"
import https from "node:https"
import { Socket } from "node:net"
import test from "node:test"
import { NextRequest } from "next/server"
import { ADMIN_SESSION_COOKIE, createSession, destroySession } from "./auth"
import { closePool, getPool } from "./database"
import { isTbankAutopayAllowed, TBANK_AUTOPAY_DISABLED } from "./tbank-urls"

test("На radioy.ru нет чтения подписчиков, писем, резервов, записей об успехе и обращений к банку", async t => {
  const saved = process.env
  process.env = {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    NEXT_PUBLIC_SITE_URL: "https://radioy.ru",
    TBANK_API_URL: "https://bank.example.invalid/v2",
    TBANK_TERMINAL_KEY: "fixture-terminal", TBANK_PASSWORD: "fixture-password",
    CRON_SECRET: "fixture-cron", TBANK_RECURRENT_TEST_SECRET: "fixture-test",
    RESEND_API_KEY: "re_fixture", RESEND_FROM_EMAIL: "no-reply@example.invalid",
  }
  const token = createSession()
  t.after(async () => {
    destroySession(token)
    await closePool()
    process.env = saved
  })
  const unexpected = () => assert.fail("Операции с БД и сетью запрещены")
  const sql = t.mock.method(getPool(), "query", unexpected)
  const tx = t.mock.method(getPool(), "connect", unexpected)
  const sockets = t.mock.method(Socket.prototype, "connect", unexpected)
  const bank = t.mock.method(https, "request", unexpected)
  const mail = t.mock.method(globalThis, "fetch", unexpected)
  const { runSubscriptionBilling } = await import("./subscription-billing")
  const { createTbankSubscriptionRenewal, claimRenewalCharge } = await import("./tbank-subscription")
  const { initTbankPayment, initTbankRecurrentChildPayment, chargeTbankRecurrentPayment } = await import("./tbank-acquiring")
  const { POST: cron } = await import("../app/api/cron/subscription-billing/route")
  const { POST: admin } = await import("../app/api/admin/subscription-billing/run/route")
  const { PUT: child } = await import("../app/api/payments/tbank/recurrent-test/route")

  // Host входящего запроса не определяет окружение.
  const request = (path: string, headers: Record<string, string>, method = "POST") =>
    new NextRequest("https://music.example.invalid" + path, { method, headers })
  const responses = [
    await cron(request("/api/cron/subscription-billing", { authorization: "Bearer fixture-cron" })),
    await admin(request("/api/admin/subscription-billing/run", { cookie: ADMIN_SESSION_COOKIE + "=" + token })),
    await child(request("/api/payments/tbank/recurrent-test", { authorization: "Bearer fixture-test" }, "PUT")),
  ]
  for (const response of responses) {
    assert.equal(response.status, 403)
    const body = await response.json()
    assert.equal(body.ok, false)
    assert.equal(body.error, TBANK_AUTOPAY_DISABLED)
  }

  const orderId = "fixture-order"
  const dueAt = "2026-12-28T17:00:00Z"
  for (const site of ["https://radioy.ru", "https://WWW.RADIOY.RU/", "https://radioy.ru.:8443", "https://a.radioy.ru", "", "invalid"]) {
    process.env.NEXT_PUBLIC_SITE_URL = site
    const result = await runSubscriptionBilling()
    assert.equal(result.ok, false, site)
    assert.deepEqual(result.errors, [TBANK_AUTOPAY_DISABLED])
    assert.deepEqual([result.usersConsidered, result.remindersSent, result.remindersQueued, result.chargesInitiated], [0, 0, 0, 0])
    const renewal = await createTbankSubscriptionRenewal({
      orderId, dueAt, totalAmount: "390.00", description: "fixture", customerEmail: "artist@example.invalid",
      planId: "start", period: "month", periodsCount: 1, rebillId: "fixture-card",
    })
    assert.deepEqual(renewal, { ok: false, error: TBANK_AUTOPAY_DISABLED })
    assert.equal(await claimRenewalCharge(orderId, "fixture", "390.00", "fixture-card", dueAt), false)
    const input = {
      amountKopecks: 39000, orderId, description: "fixture", customerKey: "fixture",
      successUrl: site + "/return", failUrl: site + "/fail",
    }
    for (const payment of [
      await initTbankRecurrentChildPayment(input),
      await initTbankPayment({ ...input, operationInitiatorType: "R" }),
      await chargeTbankRecurrentPayment({ paymentId: "fixture", rebillId: "fixture-card" }),
    ]) {
      assert.equal(payment.ok, false)
      assert.equal(payment.status, 403)
    }
  }
  for (const op of [sql, tx, sockets, bank, mail]) assert.equal(op.mock.callCount(), 0)
  process.env.NEXT_PUBLIC_SITE_URL = "https://parallaxmusic.ru"
  assert.equal(isTbankAutopayAllowed(), true)
})
