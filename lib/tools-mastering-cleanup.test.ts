import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { POST as purge } from "../app/api/admin/tools-mastering/purge-expired/route"
import { POST as scheduled } from "../app/api/cron/ai-mastering-cleanup/route"
import { ADMIN_SESSION_COOKIE, createSession, destroySession } from "./auth"
import { closePool, execute, getPool, queryOne } from "./database"
import { applyMigrations } from "./db"
import { cleanupExpiredMasteringFile, purgeExpiredToolsMasteringFiles } from "./tools-mastering-cleanup"
import { getMasteringStorageDir, prepareMasteringStorage } from "./tools-mastering-storage"

test("Очистка просроченного WAV онлайн-мастеринга", async t => {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated", CRON_SECRET: "test-only" }
  const db = await PGlite.create({ extensions: { citext } })
  const tmp = await fs.mkdtemp(path.join(process.cwd(), "_tmp_master_cleanup_"))
  const session = createSession()
  t.after(async () => {
    destroySession(session)
    await closePool()
    await db.close()
    process.env = saved
    assert.equal(path.dirname(tmp), process.cwd())
    assert.ok(path.basename(tmp).startsWith("_tmp_master_cleanup_"))
    await fs.rm(tmp, { recursive: true, force: true })
  })
  let rejectDelete = false
  const run = async (sql: string, values: unknown[] = []) => {
    if (rejectDelete && sql.includes("DELETE FROM tools_mastering_files")) throw new Error("test database failure")
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  // Две параллельные проверки cron не должны делить открытую транзакцию
  // единственного подключения PGlite при изменении порядка ответов диска.
  let tail = Promise.resolve()
  const acquire = async () => {
    const previous = tail
    let release!: () => void
    tail = new Promise<void>(resolve => { release = resolve })
    await previous
    return release
  }
  t.mock.method(pool, "query", async (sql: string, values: unknown[] = []) => {
    const release = await acquire()
    try { return await run(sql, values) } finally { release() }
  })
  t.mock.method(pool, "connect", async () => ({ query: run, release: await acquire() }))
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Внешние запросы запрещены в тесте") })
  await applyMigrations()

  // Не используем существующий каталог загрузок, даже если на машине смонтирован /data.
  const cwd = t.mock.method(process, "cwd", () => tmp)
  const access = t.mock.method(fs, "access", async () => { throw Object.assign(new Error("test storage"), { code: "ENOENT" }) })
  const dir = await getMasteringStorageDir("artist")
  access.mock.restore()
  cwd.mock.restore()
  assert.equal(dir, path.join(tmp, "data", "uploads", "tools-mastering", "artist"))

  const add = async (options: {
    owner?: string; active?: boolean; missing?: boolean; pending?: boolean; legacy?: boolean; storage?: string
  } = {}) => {
    const owner = options.owner ?? "artist"
    const id = randomUUID()
    const { dir: folder, volume } = await prepareMasteringStorage(owner)
    const name = options.storage ?? id + ".wav"
    const full = path.join(folder, name)
    if (!options.missing && !options.storage) await fs.writeFile(full, "test", { flag: "wx" })
    await execute(
      `INSERT INTO tools_mastering_files
        (id, user_id, file_name, storage_name, volume, state, used, size_bytes, expires_at)
       VALUES (?, ?, 'Песня.wav', ?, ?, ?, ?, 4, NOW() + ?::interval)`,
      [id, owner, name, options.legacy ? null : volume, options.pending ? "pending" : "ready",
        options.pending ? null : "credit", options.active ? "1 hour" : "-1 hour"],
    )
    return { id, name, full }
  }
  const row = (id: string) => queryOne("SELECT * FROM tools_mastering_files WHERE id = ?", [id])
  const admin = () => purge(new NextRequest("https://example.invalid/", {
    method: "POST", headers: { cookie: ADMIN_SESSION_COOKIE + "=" + session },
  }))
  const cron = () => scheduled(new Request("https://example.invalid/", {
    method: "POST", headers: { authorization: "Bearer test-only" },
  }))
  const empty = { deleted: 0, missing: 0, failed: 0, skipped: 0, remaining: 0, retrying: 0 }

  await t.test("Проверка владельца, срока и прав на запуск, включая незавершённое сохранение", async () => {
    const active = await add({ active: true })
    const pending = await add({ pending: true })
    const old = await add({ legacy: true })
    const other = await add({ owner: "other" })
    assert.equal((await purge(new NextRequest("https://example.invalid/"))).status, 401)
    assert.equal((await scheduled(new Request("https://example.invalid/"))).status, 403)
    assert.equal(await cleanupExpiredMasteringFile(active.id), "skipped")
    assert.deepEqual(await purgeExpiredToolsMasteringFiles("artist"), { ...empty, deleted: 2 })
    for (const { id, full } of [pending, old]) {
      await assert.rejects(fs.stat(full), { code: "ENOENT" })
      assert.equal(await row(id), undefined)
    }
    for (const { id, full } of [active, other]) {
      assert.ok(await row(id))
      assert.equal(await fs.readFile(full, "utf8"), "test")
    }
    assert.equal(await cleanupExpiredMasteringFile(other.id), "deleted")
  })

  await t.test("При EIO остаются файл и запись, ошибку видят админ и планировщик, повтор удаляет один раз", async sub => {
    const file = await add()
    const remove = sub.mock.method(fs, "unlink", async () => { throw Object.assign(new Error("disk"), { code: "EIO" }) })
    const error = await admin()
    assert.equal(error.status, 503)
    assert.deepEqual(await error.json(), { ok: false, ...empty, failed: 1, remaining: 1, retrying: 1 })
    assert.ok((await row(file.id))?.cleanup_retry_at)
    assert.equal(await fs.readFile(file.full, "utf8"), "test")
    const pending = await cron()
    assert.equal(pending.status, 503)
    assert.equal((await pending.json()).online.retrying, 1)
    assert.equal(remove.mock.callCount(), 1)
    remove.mock.mockImplementationOnce(async () => { throw Object.assign(new Error("lost mount"), { code: "ENOENT" }) })
    await execute("UPDATE tools_mastering_files SET cleanup_retry_at = NOW() WHERE id = ?", [file.id])
    const retried = await cron()
    assert.equal(retried.status, 503)
    assert.equal((await retried.json()).online.failed, 1)
    assert.equal(await fs.readFile(file.full, "utf8"), "test")
    assert.ok(await row(file.id))
    remove.mock.restore()
    assert.deepEqual(await (await admin()).json(), { ok: true, ...empty, deleted: 1 })
    await assert.rejects(fs.stat(file.full), { code: "ENOENT" })
    assert.equal((await cron()).status, 200)
    assert.deepEqual(await purgeExpiredToolsMasteringFiles(), empty)
  })

  await t.test("Отключённый и подменённый том не считаются пустым каталогом", async () => {
    const file = await add()
    const backup = dir + "-unmounted"
    await fs.rename(dir, backup)
    assert.equal(await cleanupExpiredMasteringFile(file.id), "failed")
    await assert.rejects(fs.stat(dir), { code: "ENOENT" })
    await fs.mkdir(dir)
    await fs.writeFile(file.full, "keep")
    assert.equal(await cleanupExpiredMasteringFile(file.id, true), "failed")
    assert.equal(await fs.readFile(file.full, "utf8"), "keep")
    assert.ok(await row(file.id))
    await fs.unlink(file.full)
    await fs.rmdir(dir)
    await fs.rename(backup, dir)
    await execute("UPDATE tools_mastering_files SET cleanup_retry_at = NOW() WHERE id = ?", [file.id])
    assert.deepEqual((await (await cron()).json()).online, { ...empty, deleted: 1 })
  })

  await t.test("После отката БД проверяется отсутствие на исходном томе без ложного счётчика удалений", async () => {
    const wav = await add()
    rejectDelete = true
    try {
      await assert.rejects(cleanupExpiredMasteringFile(wav.id), /test database failure/)
    } finally {
      rejectDelete = false
    }
    assert.ok(await row(wav.id))
    await assert.rejects(fs.stat(wav.full), { code: "ENOENT" })
    assert.deepEqual(await purgeExpiredToolsMasteringFiles(), { ...empty, missing: 1 })
    assert.equal(await row(wav.id), undefined)
  })

  await t.test("При отказе одной из двух проверок cron выполняет другую и фиксирует сбой", async () => {
    await add()
    for (const table of ["ai_mastering_uploads", "tools_mastering_files"]) {
      await db.exec(`ALTER TABLE ${table} RENAME TO unavailable`)
      const result = await cron()
      await db.exec(`ALTER TABLE unavailable RENAME TO ${table}`)
      assert.equal(result.status, 503)
      const data = await result.json()
      assert.equal(data.ok, false)
      if (table === "ai_mastering_uploads") {
        assert.equal(data.ai, null)
        assert.equal(data.online.deleted, 1)
      } else {
        assert.equal(data.online, null)
        assert.equal(data.ai.failed, 0)
      }
      assert.equal((await queryOne("SELECT failed FROM cron_health WHERE name = 'ai-mastering-cleanup'"))?.failed, true)
    }
    assert.equal((await cron()).status, 200)
  })

  await t.test("Ссылки, посторонние пути и старые записи без подтверждения тома сохраняются", async sub => {
    const target = await add({ active: true })
    const reference = await add({ storage: target.name })
    const hard = await add({ missing: true })
    await fs.link(target.full, hard.full)
    const absent = await add({ legacy: true, missing: true })
    const unsafe = await add({ storage: "../" + target.name })
    const link = await add()
    const original = fs.lstat
    sub.mock.method(fs, "lstat", async (...args: Parameters<typeof fs.lstat>) => {
      if (args[0] === link.full) return { isFile: (): boolean => false, isSymbolicLink: (): boolean => true }
      return original(...args)
    })
    const blocked = [reference, hard, absent, unsafe, link]
    const counts = await purgeExpiredToolsMasteringFiles()
    assert.equal(counts.deleted + counts.missing, 0)
    assert.equal(counts.failed, blocked.length)
    for (const wav of blocked) assert.ok((await row(wav.id))?.cleanup_retry_at)
    for (const wav of [target, hard, link]) assert.equal(await fs.readFile(wav.full, "utf8"), "test")
  })
})
