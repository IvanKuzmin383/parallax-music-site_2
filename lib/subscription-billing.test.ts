import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import https from "node:https"
import { Socket } from "node:net"
import { Readable } from "node:stream"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { CABINET_SESSION_COOKIE, createCabinetSession } from "./cabinet-auth"
import { closePool, execute, getPool, query } from "./database"
import { applyMigrations } from "./db"

test("пропущенное напоминание и просроченное автопродление обрабатываются по одному разу", async (t) => {
  const saved = process.env
  t.after(() => { process.env = saved })
  process.env = {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    NEXT_PUBLIC_SITE_URL: "https://music.example.invalid",
    TBANK_API_URL: "https://bank.example.invalid/v2",
    TBANK_TERMINAL_KEY: "fixture-terminal",
    TBANK_PASSWORD: "fixture-password",
    RESEND_API_KEY: "re_fixture",
    RESEND_FROM_EMAIL: "no-reply@example.invalid",
  }

  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    await db.close()
  })
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  const sockets = t.mock.method(Socket.prototype, "connect", () => assert.fail("Сеть в тесте отключена"))
  await applyMigrations()

  const inbox: Array<{ to: string[]; html: string }> = []
  t.mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
    assert.equal(String(input), "https://api.resend.com/emails")
    assert.equal(init?.method, "POST")
    inbox.push(JSON.parse(String(init?.body)))
    return Response.json({ id: "fixture-email" })
  })
  const bank: Array<{ path: string; body: Record<string, unknown> }> = []
  t.mock.method(https, "request", (options: https.RequestOptions, respond: (response: Readable) => void) => {
    assert.equal(options.hostname, "bank.example.invalid")
    assert.equal(options.method, "POST")
    const path = String(options.path)
    assert.ok(path === "/v2/Init" || path === "/v2/Charge")
    let payload = ""
    return Object.assign(new EventEmitter(), {
      setTimeout() {},
      write(data: string) { payload += data },
      end() {
        bank.push({ path, body: JSON.parse(payload) })
        const reply = { Success: true, ErrorCode: "0", PaymentId: "12345" }
        respond(Object.assign(Readable.from([Buffer.from(JSON.stringify(reply))]), { statusCode: 200 }))
      },
    })
  })

  // Почта и клиент банка читают окружение при загрузке модулей.
  const { runSubscriptionBilling } = await import("./subscription-billing")
  async function addSubscriber(id: string, due: string) {
    await execute(
      `INSERT INTO cabinet_users(id, email, password_hash, created_at, subscription_name,
         subscription_expires_at, autopay_enabled, autopay_plan_id, autopay_period,
         autopay_periods_count, autopay_next_charge_at, tbank_rebill_id)
       VALUES (?, ?, '-', NOW(), 'Start', ?, TRUE, 'start', 'month', 1, ?, ?)`,
      [id, id + "@example.invalid", due, due, "card-" + id]
    )
  }

  // Запуск 21-го пропущен. 22-го отправляем, с 23-го новые письма уже не ставим.
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-22T10:00:00+03:00") })
  const due = "2026-12-28T17:00:00.000Z"
  await addSubscriber("future", due)
  const reminder = await runSubscriptionBilling()
  const repeated = await runSubscriptionBilling()
  assert.equal(reminder.remindersSent, 1)
  assert.equal(repeated.remindersSent + repeated.remindersQueued, 0)
  assert.equal(inbox.length, 1)
  assert.deepEqual(inbox[0].to, ["future@example.invalid"])
  assert.match(inbox[0].html, /не\s+раньше/iu)
  assert.match(inbox[0].html, /28\.12\.2026.*20:00:00 МСК/u)
  assert.match(inbox[0].html, /не позднее.*23\.12\.2026/u)
  t.mock.timers.setTime(Date.parse("2026-12-23T00:00:00+03:00"))
  await addSubscriber("late", due)
  const afterDeadline = await runSubscriptionBilling()
  assert.equal(afterDeadline.remindersSent + afterDeadline.remindersQueued, 0)
  assert.equal(inbox.length, 1)
  assert.deepEqual(await query("SELECT user_id, status, attempts FROM notification_outbox"), [
    { user_id: "future", status: "sent", attempts: 1 },
  ])
  assert.equal((await query("SELECT id FROM orders")).length, 0)
  assert.equal(bank.length, 0)

  await addSubscriber("overdue", new Date(Date.now() - 3_600_000).toISOString())
  const first = await runSubscriptionBilling()
  const retry = await runSubscriptionBilling()
  assert.equal(first.chargesInitiated, 1)
  assert.equal(retry.chargesInitiated, 0)
  assert.deepEqual(bank.map(call => call.path), ["/v2/Init", "/v2/Charge"])
  assert.equal(bank[1].body.PaymentId, "12345")
  assert.equal(bank[1].body.RebillId, "card-overdue")
  assert.deepEqual(await query("SELECT id, user_id, status, payment_id, is_recurring_renewal FROM orders"), [
    { id: bank[0].body.OrderId, user_id: "overdue", status: "pending", payment_id: "12345", is_recurring_renewal: true },
  ])
  assert.equal(inbox.length, 1)
  // Отдельный расчётный период. Сверяем дату в кабинете и реально сформированном письме.
  await execute("UPDATE cabinet_users SET autopay_enabled = FALSE")
  const { GET } = await import("../app/api/cabinet/subscription/autopay/route")
  const readInfo = async (id: string) => {
    const response = await GET(new NextRequest("https://music.example.invalid/api/cabinet/subscription/autopay", {
      headers: { cookie: CABINET_SESSION_COOKIE + "=" + createCabinetSession(id + "@example.invalid") },
    }))
    assert.equal(response.status, 200)
    return response.json()
  }
  t.mock.timers.setTime(Date.parse("2026-12-26T00:00:00+03:00"))
  await addSubscriber("newyear", "2027-01-11T05:00:00Z")
  const january = await readInfo("newyear")
  assert.equal(january.disableDeadlineYmd, "2026-12-28")
  assert.equal(january.disableDeadlineProvisional, false)
  assert.equal((await runSubscriptionBilling()).remindersSent, 1)
  assert.equal(inbox.length, 2)
  assert.match(inbox[1].html, /11\.01\.2027.*08:00:00 МСК/u)
  assert.match(inbox[1].html, /не позднее.*28\.12\.2026/u)
  assert.doesNotMatch(inbox[1].html, /предварительная/u)
  t.mock.timers.setTime(Date.parse("2026-12-28T00:00:00+03:00"))
  await addSubscriber("late-january", "2027-01-07T05:00:00Z")
  assert.equal((await runSubscriptionBilling()).remindersSent, 0)
  assert.equal(inbox.length, 2)
  assert.equal(bank.length, 2)
  await addSubscriber("nextyear", "2028-01-10T05:00:00Z")
  const preliminary = await readInfo("nextyear")
  assert.equal(preliminary.disableDeadlineYmd, "2027-12-28")
  assert.equal(preliminary.disableDeadlineProvisional, true)
  assert.equal(sockets.mock.callCount(), 0)
})
