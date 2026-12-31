import assert from "node:assert/strict"
import https from "node:https"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { closePool, getPool } from "../database"
import { applyMigrations } from "../db"

test("сигналы тестового вебхука Т-Банка отделены от статуса заказа и выдачи", async (t) => {
  const db = await PGlite.create({ extensions: { citext } })
  const previous = process.env
  const terminal = "fixture-terminal"
  const password = "fixture-password"
  process.env = {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    TBANK_TERMINAL_KEY: terminal,
    TBANK_PASSWORD: password,
    TBANK_API_URL: "https://example.invalid",
  }
  t.after(async () => {
    process.env = previous
    await closePool()
    await db.close()
  })
  for (const method of ["log", "warn", "error", "info"] as const) {
    t.mock.method(console, method, () => {})
  }
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  await applyMigrations()
  await db.exec(`
    INSERT INTO orders (id,order_type,status,total_amount,user_id,created_at,payment_id)
    SELECT id,'wallet_topup','pending','100.00','absent-owner',NOW(),'fixture-' || id
    FROM (VALUES ('declined'),('returned'),('unsigned'),('interrupted')) AS fixtures(id)
  `)

  const blocked = () => { throw new Error("unexpected network") }
  const fetchCalls = t.mock.method(globalThis, "fetch", blocked)
  const httpsCalls = t.mock.method(https, "request", blocked)
  const { buildTbankToken } = await import("../tbank-acquiring")
  const { POST } = await import("../../app/api/payments/tbank/webhook/route")
  const event = (id: string, status: string, valid = true) => {
    const fields = {
      TerminalKey: terminal, OrderId: id, PaymentId: "fixture-" + id,
      Amount: 10000, Status: status, Success: status !== "REJECTED",
    }
    const Token = buildTbankToken(fields, valid ? password : "other-fixture-password")
    return POST(new NextRequest("https://example.invalid/api/payments/tbank/webhook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...fields, Token }),
    }))
  }
  const signals = async () => (await db.query(`
    SELECT order_id, failed_at IS NOT NULL AS failed, confirmed_at IS NOT NULL AS confirmed
    FROM payment_health ORDER BY order_id
  `)).rows

  for (const status of ["REJECTED", "CONFIRMED"]) {
    assert.equal((await event("unsigned", status, false)).status, 403)
    assert.equal((await event("missing", status)).status, status === "CONFIRMED" ? 503 : 200)
  }
  for (const status of ["REFUNDED", "PARTIAL_REFUNDED"]) {
    assert.equal((await event("returned", status)).status, 200)
  }
  assert.deepEqual(await signals(), [])

  assert.equal((await event("declined", "REJECTED")).status, 200)
  const declined = { order_id: "declined", failed: true, confirmed: false }
  assert.deepEqual(await signals(), [declined])
  // Повторная доставка не продлевает окно недавних отказов.
  await db.exec("UPDATE payment_health SET failed_at = NOW() - INTERVAL '1 hour' WHERE order_id = 'declined'")
  assert.equal((await event("declined", "REJECTED")).status, 200)
  const repeated = await db.query("SELECT failed_at < NOW() - INTERVAL '59 minutes' AS preserved FROM payment_health")
  assert.deepEqual(repeated.rows, [{ preserved: true }])

  // У заказа нет владельца. Транзакция пополнения откатится после записи сигнала.
  await assert.rejects(event("interrupted", "CONFIRMED"), /wallet_topup credit failed/)
  assert.deepEqual(await signals(), [
    declined,
    { order_id: "interrupted", failed: false, confirmed: true },
  ])
  const unpaid = await db.query(`
    SELECT id, status FROM orders WHERE paid_at IS NULL AND payment_id = 'fixture-' || id ORDER BY id
  `)
  assert.deepEqual(unpaid.rows, [
    { id: "declined", status: "failed" },
    { id: "interrupted", status: "pending" },
    { id: "returned", status: "pending" },
    { id: "unsigned", status: "pending" },
  ])
  assert.deepEqual((await db.query("SELECT id FROM cabinet_balance_transactions")).rows, [])

  await t.test("кабинет видит отказ в пополнении, позднее подтверждение зачисляет деньги один раз", async () => {
    const { createOrder, updateOrderStatus } = await import("../orders")
    const { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } = await import("../cabinet-auth")
    const { GET } = await import("../../app/api/cabinet/payments/order-status/route")
    const { pollPaymentReturn } = await import("../payment-return")
    const email = "wallet@example.invalid"
    await db.query("INSERT INTO cabinet_users(id, email, password_hash, created_at) VALUES ('wallet', $1, '-', NOW())", [email])
    const token = createCabinetSession(email)
    t.after(() => destroyCabinetSession(token))
    const check = (id: string) => pollPaymentReturn(id, true, new AbortController().signal, {
      attempts: 1,
      request: async (url) => GET(new NextRequest(new URL(String(url), "https://example.invalid"), {
        headers: { cookie: CABINET_SESSION_COOKIE + "=" + token },
      })),
    })
    const wallet = async () => (await db.query(`
      SELECT wallet_balance::int AS balance,
        (SELECT COUNT(*)::int FROM cabinet_balance_transactions WHERE user_id = 'wallet' AND type = 'topup') AS topups
      FROM cabinet_users WHERE id = 'wallet'
    `)).rows

    const decline = async (status: string) => {
      const { id } = await createOrder({ orderType: "wallet_topup", userId: "wallet", totalAmount: "100.00" })
      await updateOrderStatus(id, "pending", { paymentId: "fixture-" + id })
      assert.equal((await event(id, "AUTHORIZED")).status, 200)
      assert.equal((await check(id)).status, "waiting")
      assert.equal((await event(id, status)).status, 200)
      assert.equal((await check(id)).status, "failed", status)
      assert.deepEqual(await wallet(), [{ balance: 0, topups: 0 }])
      return id
    }
    for (const status of ["CANCELED", "REVERSED", "DEADLINE_EXPIRED"]) await decline(status)
    const id = await decline("REJECTED")
    for (const next of ["CONFIRMED", "CONFIRMED", "REJECTED"]) {
      assert.equal((await event(id, next)).status, 200)
      assert.equal((await check(id)).status, "paid")
      assert.deepEqual(await wallet(), [{ balance: 100, topups: 1 }])
    }
  })
  assert.equal(fetchCalls.mock.callCount(), 0)
  assert.equal(httpsCalls.mock.callCount(), 0)
})
