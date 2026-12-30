import assert from "node:assert/strict"
import https from "node:https"
import { EventEmitter } from "node:events"
import { Readable } from "node:stream"
import test from "node:test"
import { buildTbankToken, initTbankPayment, initTbankRecurrentChildPayment, verifyTbankNotification } from "./tbank-acquiring"
import { assertTbankConfigured } from "./tbank-cabinet-payment"
import { getTbankNotificationUrl, subscriptionReturnUrls } from "./tbank-urls"

const site = "https://stage.example.invalid"
const id = "9548bd52-6f74-471b-a170-228af05ac810"

test("Уведомление с полем Password отклоняется независимо от его значения", () => {
  const fields = { OrderId: id, PaymentId: "fixture", Status: "CONFIRMED" }
  const body = { ...fields, Token: buildTbankToken(fields, "synthetic") }
  assert.equal(verifyTbankNotification(body, "synthetic"), true)
  for (const Password of ["synthetic", "", null, undefined, {}]) {
    assert.equal(verifyTbankNotification({ ...body, Password }, "synthetic"), false)
  }
})

test("Т-Банк использует одно окружение для заказа, возврата и уведомления", async t => {
  const saved = process.env
  t.after(() => { process.env = saved })
  process.env = {
    NODE_ENV: "test", NEXT_PUBLIC_SITE_URL: site + "/",
    TBANK_TERMINAL_KEY: "TEST", TBANK_PASSWORD: "synthetic",
    TBANK_NOTIFICATION_URL: "https://old.example.invalid/api/payments/tbank/webhook",
    YOOKASSA_RETURN_URL: "https://prod.example.invalid/payment",
  }
  assert.ok(assertTbankConfigured().ok)
  assert.equal(getTbankNotificationUrl(), site + "/api/payments/tbank/webhook")
  for (const setting of [
    "", "https://old.example.invalid/pay/start", "/pay/pro", "not a URL",
    "/cabinet/subscription?payment=fail&orderId=other&buy=fix#old", "//example.invalid", "/cabinet",
  ]) {
    process.env.TBANK_SUBSCRIPTION_RETURN_URL = setting
    assert.deepEqual(subscriptionReturnUrls(id), {
      successUrl: site + "/cabinet/subscription?payment=return&orderId=" + id,
      failUrl: site + "/cabinet/subscription?payment=fail&orderId=" + id,
    })
  }

  const calls: Array<Record<string, string>> = []
  t.mock.method(https, "request", (_options: unknown, callback: (response: Readable) => void) => {
    const req = new EventEmitter()
    let content = ""
    return Object.assign(req, {
      setTimeout() {},
      write(data: string) { content += data },
      end() {
        calls.push(JSON.parse(content))
        const body = { Success: true, ErrorCode: "0", PaymentId: "123", PaymentURL: "https://bank.example.invalid/123" }
        callback(Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { statusCode: 200 }))
      },
    })
  })
  const urls = subscriptionReturnUrls(id)
  const input = { ...urls, amountKopecks: 100, orderId: id, description: "fixture", customerKey: "fixture" }
  assert.equal((await initTbankPayment(input)).ok, true)
  assert.equal((await initTbankRecurrentChildPayment(input)).ok, true)
  assert.equal(calls.length, 2)
  for (const body of calls) {
    assert.equal(body.NotificationURL, getTbankNotificationUrl())
    assert.equal(body.SuccessURL, urls.successUrl)
    assert.equal(body.FailURL, urls.failUrl)
    assert.ok(verifyTbankNotification(body, "synthetic"))
  }
  const other = "https://old.example.invalid/return"
  assert.equal((await initTbankPayment({ ...input, successUrl: other })).ok, false)
  assert.equal((await initTbankRecurrentChildPayment({ ...input, failUrl: other })).ok, false)
  for (const value of ["", "invalid", "http://stage.example.invalid", "https://test@stage.example.invalid", site + "/other", site + "?foo=bar"]) {
    process.env.NEXT_PUBLIC_SITE_URL = value
    assert.equal(assertTbankConfigured().ok, false)
    assert.equal((await initTbankPayment(input)).ok, false)
  }
  assert.equal(calls.length, 2)
  process.env.NEXT_PUBLIC_SITE_URL = "http://127.0.0.1:3141"
  assert.equal(getTbankNotificationUrl(), "http://127.0.0.1:3141/api/payments/tbank/webhook")
})
