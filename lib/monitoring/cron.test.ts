import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { POST as notifications } from "../../app/api/cron/notifications/route"
import { closePool, getPool } from "../database"
import { monitorCron, readCronHealth } from "./cron"

test("учёт запусков cron на изолированной БД", async (t) => {
  const saved = { ...process.env }
  process.env.DATABASE_URL = "postgresql://test@127.0.0.1:1/isolated"
  process.env.CRON_SECRET = "test-only"
  const db = await PGlite.create()
  t.after(async () => {
    await closePool()
    await db.close()
    process.env = saved
  })
  await db.exec(await readFile("migrations/057_cron_health.sql", "utf8"))
  t.mock.method(getPool(), "query", async (sql: string, values: unknown[] = []) => {
    const result = await db.query(sql, values)
    return { rows: result.rows, rowCount: result.affectedRows }
  })

  const denied = await notifications(new Request("https://example.invalid/api/cron/notifications"))
  assert.equal(denied.status, 401)
  assert.deepEqual(await readCronHealth(), [])

  const empty = Response.json({ ok: true, expired: 0 })
  assert.equal(await monitorCron("upload-drafts-cleanup", async () => empty), empty)
  const [first] = await readCronHealth()
  assert.equal(first.name, "upload-drafts-cleanup")
  assert.equal(first.failed, false)
  assert.ok(Number.isFinite(Date.parse(first.lastRun)))
  assert.equal(first.lastSuccess, first.lastRun)
  const failure = new Error("test failure")
  await assert.rejects(monitorCron("upload-drafts-cleanup", async () => { throw failure }), failure)
  const [second] = await readCronHealth()
  assert.equal(second.failed, true)
  assert.equal(second.lastSuccess, first.lastSuccess)

  const partial = { ok: true, errors: ["operation failed"] }
  assert.equal(await monitorCron("subscription-billing", async () => partial), partial)
  const billing = (await readCronHealth()).find(row => row.name === "subscription-billing")
  assert.equal(billing?.failed, true)
  assert.equal(billing?.lastSuccess, null)

  // Более новый запрос заканчивается раньше. Поздний результат не заменяет его статус.
  await monitorCron("notifications", async () => {
    await monitorCron("notifications", async () => new Response(null, { status: 503 }))
    return empty
  })
  const notices = (await readCronHealth()).find(row => row.name === "notifications")
  assert.equal(notices?.failed, true)
  assert.ok(notices?.lastSuccess)
  await monitorCron("kyc-cleanup", async () => {
    await monitorCron("kyc-cleanup", async () => empty)
    return new Response(null, { status: 500 })
  })
  assert.equal((await readCronHealth()).find(row => row.name === "kyc-cleanup")?.failed, false)

  const log = t.mock.method(console, "error", () => {})
  await db.exec("DROP TABLE cron_health")
  assert.equal(await monitorCron("ai-mastering-cleanup", async () => empty), empty)
  await db.exec("DROP SEQUENCE cron_health_run_seq")
  await assert.rejects(monitorCron("notifications", async () => { throw failure }), failure)
  assert.deepEqual(log.mock.calls.map(call => call.arguments), [
    ["[cron-health] status unavailable", "ai-mastering-cleanup"],
    ["[cron-health] status unavailable", "notifications"],
  ])
})
