import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { lstat, mkdir, mkdtemp, readdir, realpath, rm, truncate, unlink, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test, { type TestContext } from "node:test"
import type { NextRequest } from "next/server"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { applyMigrations } from "./db"
import { closePool, getPool } from "./database"
import {
  finishMasteringUpload, publishMasteringFiles, publishMasteringUpload,
  removeMasteringBatch, retryMasteringCleanup,
} from "./ai-mastering-uploads"
import { MultipartRequestError, parseMultipartRequestStream } from "./node-streaming-multipart"

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), "mastering-"))
  t.after(() => rm(root, { force: true, recursive: true }))
  const stat = await lstat(root, { bigint: true })
  const volume = `${await realpath(root)}:${stat.dev}:${stat.ino}`
  const id = randomUUID()
  const uploadDir = path.join(root, `.incoming-${id}`)
  await mkdir(uploadDir)
  const orderId = randomUUID()
  const batch = { root, id, uploadDir, volume }
  const failed = { id, volume, order_id: orderId, reason: "upload_failed" as const }
  const declined = { ...failed, reason: "declined" as const }
  async function part(size: number) {
    const tempFilePath = path.join(uploadDir, `${randomUUID()}.part`)
    await writeFile(tempFilePath, "")
    await truncate(tempFilePath, size)
    return { tempFilePath, fieldName: "audio", originalFilename: "тест.wav", mimeType: "audio/wav", size }
  }
  return { batch, orderId, failed, declined, part, target: path.join(root, orderId) }
}

test("AI-мастеринг переносит пакет без копирования и разделяет области очистки", async (t) => {
  const { batch, orderId, failed, declined, part, target } = await fixture(t)
  const large = await part(90 * 1024 * 1024)
  const before = await lstat(large.tempFilePath, { bigint: true })
  await publishMasteringFiles(batch, orderId, [large, await part(64)])
  await removeMasteringBatch(batch.root, failed)
  assert.deepEqual((await readdir(target)).sort(), ["track-1.wav", "track-2.wav"])
  const after = await lstat(path.join(target, "track-1.wav"), { bigint: true })
  assert.equal(after.ino, before.ino)
  assert.equal(after.size, before.size)
  await removeMasteringBatch(batch.root, declined)
  await removeMasteringBatch(batch.root, declined)
  assert.deepEqual(await readdir(batch.root), [])
})

test("При частичном переносе каталог заказа не виден, временные файлы удаляются вместе", async (t) => {
  const { batch, orderId, failed, part } = await fixture(t)
  const files = [await part(128), { ...await part(64), size: 63 }]
  await assert.rejects(publishMasteringFiles(batch, orderId, files), /INVALID_MASTERING_SIZE/)
  assert.deepEqual(await readdir(batch.root), [path.basename(batch.uploadDir)])
  await removeMasteringBatch(batch.root, failed)
  assert.deepEqual(await readdir(batch.root), [])
})

test("Очистка не затрагивает посторонние файлы, чужой том или некорректный путь", async (t) => {
  const { batch, orderId, declined, part, target } = await fixture(t)
  await publishMasteringFiles(batch, orderId, [await part(128)])
  await assert.rejects(removeMasteringBatch(batch.root, { ...declined, volume: "other" }), /VOLUME_CHANGED/)
  await assert.rejects(removeMasteringBatch(batch.root, { ...declined, order_id: "../" }), /INVALID_MASTERING_ID/)
  await writeFile(path.join(target, "keep.txt"), "")
  await assert.rejects(removeMasteringBatch(batch.root, declined), /UNKNOWN_MASTERING_CONTENTS/)
  assert.deepEqual((await readdir(target)).sort(), ["keep.txt", "track-1.wav"])
})

test("При превышении лимита или обрыве multipart все файлы закрываются и удаляются", async (t) => {
  const { batch } = await fixture(t)
  const start = '--test\r\nContent-Disposition: form-data; name="audio_0"; filename="test.wav"\r\n\r\n'
  for (const [body, status] of [[start + "123456789\r\n--test--\r\n", 413], [start + "1234", 400]] as const) {
    const request = new Request("https://test.invalid", {
      method: "POST", headers: { "content-type": "multipart/form-data; boundary=test" }, body,
    }) as NextRequest
    await assert.rejects(parseMultipartRequestStream(request, {
      strictFileWrites: true, uploadDir: batch.uploadDir, maxFileSizeBytes: 9,
    }), (error) => error instanceof MultipartRequestError && error.status === status)
    assert.deepEqual(await readdir(batch.uploadDir), [])
  }
})

test("Очистка AI-мастеринга повторно сверяет оплату, выдачу и движения в PostgreSQL", async (t) => {
  const { batch, orderId, part } = await fixture(t)
  const { root, volume } = batch
  const previous = process.env.DATABASE_URL
  process.env.DATABASE_URL = "postgresql://test@127.0.0.1:1/isolated"
  const db = new PGlite({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    if (previous === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = previous
    await db.close()
  })
  const pool = getPool()
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })
  await applyMigrations()

  const order = (id: string, status = "failed") =>
    db.query(`INSERT INTO orders (id, status, order_type, created_at, total_amount, user_id)
              VALUES ($1, $2, 'ai_mastering', NOW(), '500.00', 'artist')`, [id, status])
  await order(orderId, "pending")
  await db.query("INSERT INTO ai_mastering_uploads(id, volume) VALUES ($1, $2)", [batch.id, volume])
  await assert.rejects(publishMasteringUpload(batch, orderId, [
    await part(32), { ...await part(8), size: 12 },
  ]), /INVALID_MASTERING_SIZE/)
  await finishMasteringUpload(batch, false)
  assert.deepEqual(await readdir(root), [])
  assert.deepEqual((await db.query("SELECT status FROM orders WHERE id = $1", [orderId])).rows, [{ status: "failed" }])

  async function queue(status = "failed", reason: string | null = "declined") {
    const id = randomUUID()
    await order(id, status)
    await mkdir(path.join(root, id))
    await writeFile(path.join(root, id, "track-1.wav"), "data")
    await db.query(`INSERT INTO ai_mastering_uploads(id, order_id, volume, reason, cleanup_after)
                    VALUES ($1, $2, $3, $4, CASE WHEN $4::text IS NULL THEN NULL ELSE NOW() END)`,
      [randomUUID(), id, volume, reason])
    return id
  }
  const safe = await queue()
  const unknown = await queue("failed", null)
  const protectedIds = [await queue("paid"), await queue("pending")]
  const guards = [
    "UPDATE orders SET payment_id = 'uncertain' WHERE id = $1",
    "UPDATE orders SET paid_at = NOW() WHERE id = $1",
    "UPDATE orders SET order_type = 'subscription' WHERE id = $1",
    "INSERT INTO service_fulfillments VALUES ($1, 'pending', NOW(), NOW())",
    ...["pending", "review", "completed"].map((state) =>
      `INSERT INTO wallet_order_fulfillments(order_id, user_id, state) VALUES ($1, 'artist', '${state}')`),
    `INSERT INTO cabinet_balance_transactions(id, user_id, type, amount, operation_key, created_at)
     VALUES ('debit', 'artist', 'service_payment', 500, $1, NOW())`,
    `INSERT INTO cabinet_balance_transactions(id, user_id, type, amount, note, created_at)
     VALUES ('old', 'artist', 'service_payment', 500, 'Оплата услуги с баланса (заказ ' || $1 || ')', NOW())`,
  ]
  for (const sql of guards) {
    const id = await queue()
    await db.query(sql, [id])
    protectedIds.push(id)
  }
  const retry = await queue()
  const latePayment = await queue()
  for (const id of [retry, latePayment]) await writeFile(path.join(root, id, "blocked"), "")
  const empty = { removed: 0, review: 0, failed: 0, skipped: 0 }
  assert.deepEqual(await retryMasteringCleanup(root), {
    ...empty, removed: 1, failed: 2, review: protectedIds.length,
  })
  assert.ok(!(await readdir(root)).includes(safe))
  assert.deepEqual(await retryMasteringCleanup(root), empty)
  for (const id of [retry, latePayment]) await unlink(path.join(root, id, "blocked"))
  await db.query("UPDATE orders SET status = 'paid' WHERE id = $1", [latePayment])
  await db.exec("UPDATE ai_mastering_uploads SET cleanup_after = NOW() WHERE attempts = 1")
  assert.deepEqual(await retryMasteringCleanup(root), { ...empty, removed: 1, review: 1 })
  assert.deepEqual(await retryMasteringCleanup(root), empty)
  const kept = [...protectedIds, unknown, latePayment]
  assert.deepEqual((await readdir(root)).sort(), kept.sort())
  for (const id of kept) assert.deepEqual(await readdir(path.join(root, id)), ["track-1.wav"])
})
