import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { GET } from "../../app/api/monitoring/health/route"
import { closePool, getPool } from "../database"
import { applyMigrations } from "../db"
import { snapshotSchema } from "./snapshot"
import { missingAutopayCalendarYear } from "../business-days-ru"

test("доступ и показатели мониторинга на изолированной БД", async (t) => {
  const db = await PGlite.create({ extensions: { citext } })
  const previous = process.env
  const key = "canary-monitor-" + "m".repeat(32)
  const cron = "canary-cron-" + "c".repeat(32)
  process.env = {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    CRON_SECRET: cron,
    AMVERA_DATA_PATH: "true",
    KYC_STORAGE_ROOT: path.resolve("canary-storage"),
  }
  t.after(async () => {
    process.env = previous
    await closePool()
    await db.close()
  })

  let offline = false
  const statements: string[] = []
  const run = async (sql: string, values: unknown[] = []) => {
    statements.push(sql)
    if (offline) throw new Error("canary-database")
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  await applyMigrations()
  await applyMigrations()
  await db.exec(`
    INSERT INTO cron_health (name,run_id,last_run,last_success,failed)
      VALUES ('notifications',1,NOW(),NOW(),FALSE), ('future-task',2,NOW(),NOW(),FALSE);
    INSERT INTO notification_outbox (id,channel,status,finished_at,available_at,payload) VALUES
      ('form:canary-id:email','email','failed',NOW(),NOW(),'{"to":"canary@example.invalid"}'),
      ('expired','email','failed',NOW() - INTERVAL '20 minutes',NOW(),NULL),
      ('waiting','staff_telegram','pending',NULL,NOW() - INTERVAL '6 minutes',NULL),
      ('retry','staff_telegram','pending',NULL,NOW() + INTERVAL '1 minute',NULL);
    INSERT INTO ai_mastering_uploads (id,volume,reason,created_at) VALUES
      ('review','canary-volume','upload_failed',NOW()),
      ('stalled','canary-volume',NULL,NOW() - INTERVAL '25 hours'),
      ('recent','canary-volume',NULL,NOW());
    INSERT INTO orders (id,order_type,status,created_at,total_amount)
      VALUES ('canary-order','subscription','pending',NOW() - INTERVAL '2 hours','100');
  `)
  statements.length = 0
  const stat = t.mock.method(fs, "stat", async () => ({ dev: 1, isDirectory: () => true }))
  t.mock.method(fs, "statfs", async () => ({
    blocks: 100, bavail: 25, bsize: 4096, files: 100, ffree: 80,
  }))
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected network") })

  const request = async (token: string, query = "", status = 200) => {
    const result = await GET(new Request("https://example.invalid/api/monitoring/health" + query, {
      headers: token ? { authorization: "Bearer " + token } : {},
    }))
    assert.equal(result.status, status)
    assert.match(result.headers.get("cache-control") ?? "", /no-store/)
    assert.equal(result.headers.get("x-robots-tag"), "noindex")
    const body = await result.text()
    assert.doesNotMatch(body, /canary|notification_outbox|postgresql:|SELECT /i)
    if (status !== 200) assert.equal(body, "")
    return body
  }
  const read = async (query = "") => {
    const raw = JSON.parse(await request(key, query))
    const parsed = snapshotSchema.parse(raw)
    // Проверяем фактический ответ, включая лишние поля, которые Zod мог бы отбросить.
    assert.deepEqual(raw, parsed)
    return parsed
  }

  await request(key, "", 401)
  for (const invalid of ["short", cron]) {
    process.env.MONITOR_SECRET = invalid
    await request(invalid, "", 401)
  }
  process.env.MONITOR_SECRET = key
  await request("", "?payments=1&secret=" + key, 401)
  await request(key.slice(0, -1) + "x", "", 401)
  await request(cron, "", 401)
  assert.equal(stat.mock.callCount(), 0)
  assert.equal(statements.length, 0)

  const fast = await read()
  assert.equal(fast.stageBillingOff, false)
  assert.equal("workQueues" in fast, false)
  assert.equal(fast.missingAutopayCalendarYear, missingAutopayCalendarYear(new Date(fast.at)))
  assert.equal(fast.database, true)
  assert.equal(fast.maintenance, false)
  assert.deepEqual(fast.disks, [{ kind: "app", freePercent: 25, freeBytes: 102400, inodesPercent: 80 }])
  assert.deepEqual(fast.crons?.map(row => [row.name, row.failed]), [["notifications", false]])
  assert.deepEqual(fast.notifications, { failed: 1, delayed: 1, forms: 1, ready: 1 })
  assert.equal("payments" in fast, false)
  assert.equal("cleanupReview" in fast, false)
  assert.doesNotMatch(statements.join("\n"), /\borders\b|ai_mastering_uploads/i)

  process.env.MAINTENANCE_MODE = "1"
  process.env.NEXT_PUBLIC_SITE_URL = "https://radioy.ru"
  const deep = await read("?payments=1")
  assert.equal(deep.stageBillingOff, true)
  assert.deepEqual(deep.workQueues, { stalledTracks: 0, overdueDrafts: 0 })
  assert.equal(deep.maintenance, true)
  assert.deepEqual(deep.payments, { failed: 0, pending: 1, unfulfilled: 0 })
  assert.equal(deep.cleanupReview, 2)

  await db.exec("ALTER TABLE notification_outbox RENAME TO unavailable_outbox")
  const partial = await read("?payments=1")
  assert.equal(partial.database, true)
  assert.equal(partial.notifications, null)
  assert.deepEqual(partial.crons, fast.crons)
  assert.deepEqual(partial.payments, deep.payments)
  assert.equal(partial.cleanupReview, 2)
  await db.exec("ALTER TABLE unavailable_outbox RENAME TO notification_outbox")

  offline = true
  statements.length = 0
  const down = await read("?payments=1")
  assert.equal(statements.length, 1)
  assert.equal(down.database, false)
  assert.deepEqual(down.disks, fast.disks)
  assert.equal(down.crons, null)
  assert.equal(down.notifications, null)
  assert.equal(down.payments, null)
  assert.equal(down.cleanupReview, null)
  offline = false
  assert.deepEqual((await read()).notifications, fast.notifications)
  assert.equal(network.mock.callCount(), 0)
})
