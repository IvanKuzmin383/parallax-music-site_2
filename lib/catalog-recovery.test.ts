import assert from "node:assert/strict"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { closePool, getPool, queryOne } from "./database"
import { applyMigrations } from "./db"
import { ensurePaidCatalogEntry } from "./fulfill-paid-order"
import { createOrder } from "./orders"
import { payOrderFromWallet } from "./cabinet-wallet-pay"

test("Ручное восстановление карточки оплаченного заказа", async t => {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => { await closePool(); await db.close(); process.env = saved })
  const network = t.mock.method(globalThis, "fetch", () => assert.fail("Сеть в тесте отключена"))
  t.mock.method(console, "log", () => {})
  let fault = ""
  const run = async (sql: string, values: unknown[] = []) => {
    if (fault && sql.includes("INSERT INTO " + fault)) throw new Error("TEST_FAILURE")
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  await applyMigrations()
  await db.exec(`INSERT INTO cabinet_users(id, email, password_hash, created_at, wallet_balance)
    VALUES ('owner', 'owner@example.invalid', '-', NOW(), 1000)`)
  for (const [table, orderType] of [["video_clips", "music_video"], ["publicka_placements", "business_music"]] as const) {
    await t.test(`${table} создаётся один раз, сверка остаётся открытой`, async probe => {
      probe.mock.method(console, "error", () => {})
      const order = await createOrder({
        orderType, userId: "owner", tracksCount: 1, totalAmount: "100.00",
        serviceDetails: { trackTitle: "Song", trackId: "track", fileUrl: "https://example.invalid/clip" },
      })
      await assert.rejects(ensurePaidCatalogEntry(order.id), /CATALOG_PAYMENT_UNCONFIRMED/)
      fault = table
      assert.equal((await payOrderFromWallet(order)).ok, false)
      fault = ""
      const entry = () => queryOne(`SELECT COUNT(*)::int AS n, MAX(id) AS id, MAX(user_id) AS owner
        FROM ${table} WHERE order_id = ?`, [order.id])
      assert.equal((await entry())?.n, 0)
      const snapshot = () => queryOne(`
        SELECT o.status, o.payment_id, w.state, u.wallet_balance,
          (SELECT COUNT(*)::int FROM cabinet_balance_transactions WHERE operation_key = o.id) AS movements,
          (SELECT COUNT(*)::int FROM notification_outbox) AS notifications
        FROM orders o JOIN wallet_order_fulfillments w ON w.order_id = o.id
        JOIN cabinet_users u ON u.id = o.user_id WHERE o.id = ?`, [order.id])
      const before = await snapshot()
      assert.ok(before?.status === "paid" && before.state === "review" && before.movements === 1)
      await ensurePaidCatalogEntry(order.id)
      const first = await entry()
      assert.ok(first?.n === 1 && first.owner === "owner")
      await ensurePaidCatalogEntry(order.id)
      assert.deepEqual(await entry(), first)
      assert.deepEqual(await snapshot(), before)
    })
  }
  assert.equal(network.mock.callCount(), 0)
})
