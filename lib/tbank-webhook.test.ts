import assert from "node:assert/strict"
import https from "node:https"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { closePool, getPool } from "./database"
import { applyMigrations } from "./db"
import { buildTbankToken } from "./tbank-acquiring"

test("Т-Банк вне стейджа проверяет платёж и сохраняет возвраты для ручной сверки", async t => {
  const saved = process.env
  const password = "test-password"
  const terminal = "test-terminal"
  const site = "https://example.invalid"
  process.env = {
    NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    NEXT_PUBLIC_SITE_URL: site, TBANK_PASSWORD: password, TBANK_TERMINAL_KEY: terminal,
  }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    await db.close()
    process.env = saved
  })
  const blocked = () => assert.fail("Сеть отключена")
  const fetchCalls = t.mock.method(globalThis, "fetch", blocked)
  const httpsCalls = t.mock.method(https, "request", blocked)
  t.mock.method(console, "log", () => {})
  let failReview = false
  let failPaid = false
  const run = async (sql: string, values: unknown[] = []) => {
    if (failReview && sql.includes("INSERT INTO tbank_payment_reviews")) throw new Error("review unavailable")
    if (failPaid && sql.startsWith("UPDATE orders SET status") && values.includes("paid")) throw new Error("write interrupted")
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  await applyMigrations()
  await db.exec(`
    INSERT INTO cabinet_users (id,email,password_hash,created_at,wallet_balance)
      VALUES ('u','artist@example.invalid','-',NOW(),40);
    INSERT INTO orders (id,user_id,order_type,status,payment_id,total_amount,created_at,tracks_count)
      SELECT id,'u',kind,state,payment,'100.00',NOW(),2 FROM (VALUES
        ('paid','wallet_topup','paid','101'), ('unbound','wallet_topup','pending',NULL),
        ('early','wallet_topup','pending','102'), ('late','wallet_topup','pending','103'),
        ('tools','tools_mastering_download','pending','104'), ('broken','tools_mastering_download','pending','105'),
        ('other','business_music','paid','106'), ('wallet','fix_pack','paid','wallet:operation'),
        ('before-init','wallet_topup','pending',NULL),
        ('duplicate-a','wallet_topup','pending','107'), ('duplicate-b','wallet_topup','pending','107')
      ) AS fixtures(id,kind,state,payment)
  `)
  const { POST } = await import("../app/api/payments/tbank/webhook/route")
  const notify = (orderId: string, paymentId: string | number, status: string, extra: Record<string, unknown> = {}) => {
    const fields = {
      TerminalKey: terminal, OrderId: orderId, PaymentId: paymentId, Amount: 10000, Status: status,
      Success: status !== "REJECTED", ...extra,
    }
    return POST(new NextRequest(site + "/api/payments/tbank/webhook", {
      method: "POST", body: JSON.stringify({ ...fields, Token: buildTbankToken(fields, password) }),
    }))
  }
  const balance = async () => (await db.query(
    "SELECT wallet_balance::int AS wallet, tools_mastering_credits AS credits FROM cabinet_users WHERE id='u'",
  )).rows
  const reviews = async (id: string) => (await db.query<{
    reason: string; bank_status: string; amount: number; seen: number
  }>(
    `SELECT reason, bank_status, amount_kopecks::int AS amount, deliveries::int AS seen
     FROM tbank_payment_reviews WHERE order_id = $1 ORDER BY id`, [id],
  )).rows

  await t.test("нет настроек, другой терминал и противоречивые поля не подтверждают заказ", async sub => {
    sub.mock.method(console, "error", () => {})
    delete process.env.TBANK_PASSWORD
    assert.equal((await notify("late", 103, "CONFIRMED")).status, 503)
    process.env.TBANK_PASSWORD = password
    assert.equal((await notify("late", 103, "CONFIRMED", { TerminalKey: "different" })).status, 403)
    assert.equal((await notify("late", 103, "CONFIRMED", { Password: "unexpected" })).status, 403)
    for (const extra of [{ Success: false }, { ErrorCode: "1" }, { Amount: "10000abc" },
      { Amount: 10000.1 }, { PaymentId: null }, { OrderId: "" }]) {
      assert.equal((await notify("late", 103, "CONFIRMED", extra)).status, 400)
    }
    assert.deepEqual(await reviews("late"), [])
  })

  await t.test("для неизвестных, неподтверждённых и несовпадающих реквизитов нет выдачи", async () => {
    for (let i = 0; i < 2; i++) {
      assert.equal((await notify("missing", 111, "CONFIRMED")).status, 503)
      assert.equal((await notify("unbound", 112, "CONFIRMED")).status, 503)
    }
    assert.deepEqual(await reviews("missing"), [
      { reason: "unknown_order", bank_status: "CONFIRMED", amount: 10000, seen: 2 },
    ])
    assert.equal((await notify("duplicate-a", 107, "CONFIRMED")).status, 400)
    assert.equal((await notify("wallet", "wallet:operation", "CONFIRMED")).status, 400)
    assert.equal((await notify("paid", 101, "CONFIRMED", { Amount: 9999 })).status, 400)
    assert.equal((await notify("paid", 103, "CONFIRMED")).status, 400)
    assert.equal((await notify("late", 101, "REJECTED")).status, 400)
    assert.equal((await notify("late", 101, "REFUNDED")).status, 400)
    assert.equal((await notify("late", 103, "PARTIAL_REFUNDED", { Amount: 12000 })).status, 400)
    assert.deepEqual(await balance(), [{ wallet: 40, credits: 0 }])
    assert.deepEqual((await db.query("SELECT status FROM orders WHERE id='late'")).rows, [{ status: "pending" }])
  })

  await t.test("два частичных и полный возврат, их повторы и повтор после ручной сверки", async () => {
    for (let i = 0; i < 2; i++) {
      await notify("paid", 101, "PARTIAL_REFUNDED", { Amount: 3000, RefundId: "a" })
      await notify("paid", "101", "PARTIAL_REFUNDED", { Amount: "3000", RefundId: "b" })
      await notify("paid", 101, "REFUNDED")
    }
    assert.deepEqual((await reviews("paid")).filter(row => row.reason === "refund"), [
      { reason: "refund", bank_status: "PARTIAL_REFUNDED", amount: 3000, seen: 2 },
      { reason: "refund", bank_status: "PARTIAL_REFUNDED", amount: 3000, seen: 2 },
      { reason: "refund", bank_status: "REFUNDED", amount: 10000, seen: 2 },
    ])
    await db.exec("UPDATE tbank_payment_reviews SET reviewed_at = NOW() WHERE order_id='paid'")
    assert.equal((await notify("paid", 101, "REFUNDED")).status, 200)
    assert.equal((await notify("paid", 101, "CONFIRMED")).status, 200)
    assert.deepEqual((await db.query("SELECT id FROM tbank_payment_reviews WHERE order_id='paid' AND reviewed_at IS NULL")).rows, [])
    assert.deepEqual((await db.query("SELECT status FROM orders WHERE id='paid'")).rows, [{ status: "paid" }])
    assert.deepEqual((await db.query("SELECT * FROM stage_conversion_refunds")).rows, [])
    assert.deepEqual(await balance(), [{ wallet: 40, credits: 0 }])
  })

  await t.test("отказ БД не подтверждает возврат, повтор восстанавливает сверку обычной услуги", async () => {
    failReview = true
    await assert.rejects(notify("other", 106, "REFUNDED"), /review unavailable/)
    failReview = false
    assert.equal((await notify("other", 106, "REFUNDED")).status, 200)
    assert.deepEqual(await reviews("other"), [{ reason: "refund", bank_status: "REFUNDED", amount: 10000, seen: 1 }])
  })

  await t.test("подтверждение после возврата требует сверки, после отказа зачисляет один раз", async () => {
    assert.equal((await notify("before-init", 108, "PARTIAL_REFUNDED", { Amount: 100 })).status, 503)
    await db.exec("UPDATE orders SET payment_id = '108' WHERE id = 'before-init'")
    assert.equal((await notify("before-init", 108, "PARTIAL_REFUNDED", { Amount: 100 })).status, 200)
    assert.equal((await notify("before-init", 108, "CONFIRMED")).status, 409)
    assert.equal((await notify("early", 102, "REFUNDED")).status, 200)
    assert.equal((await notify("early", 102, "CONFIRMED")).status, 409)
    assert.deepEqual(await balance(), [{ wallet: 40, credits: 0 }])
    for (const status of ["REJECTED", "CONFIRMED", "CONFIRMED", "REJECTED"]) {
      assert.equal((await notify("late", 103, status)).status, 200)
    }
    assert.deepEqual(await balance(), [{ wallet: 140, credits: 0 }])
  })

  await t.test("конкурирующие подтверждения и сбой после начисления не удваивают кредиты", async () => {
    const results = await Promise.all([notify("tools", 104, "CONFIRMED"), notify("tools", 104, "CONFIRMED")])
    assert.ok(results.some(result => result.status === 200))
    assert.equal((await notify("tools", 104, "CONFIRMED")).status, 200)
    assert.deepEqual(await balance(), [{ wallet: 140, credits: 2 }])
    failPaid = true
    await assert.rejects(notify("broken", 105, "CONFIRMED"), /write interrupted/)
    failPaid = false
    assert.equal((await notify("broken", 105, "CONFIRMED")).status, 503)
    assert.deepEqual(await balance(), [{ wallet: 140, credits: 4 }])
    assert.deepEqual(await reviews("broken"), [
      { reason: "credit_delivery_interrupted", bank_status: "CONFIRMED", amount: 10000, seen: 1 },
    ])
  })
  assert.equal(fetchCalls.mock.callCount(), 0)
  assert.equal(httpsCalls.mock.callCount(), 0)
})
