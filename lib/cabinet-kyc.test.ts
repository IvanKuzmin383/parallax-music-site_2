import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { Socket } from "node:net"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { POST as review } from "../app/api/admin/kyc/[id]/route"
import { ADMIN_SESSION_COOKIE, createSession, destroySession } from "./auth"
import { getAllCabinetUsers, getCabinetUserByEmail, getCabinetUserById } from "./cabinet-users"
import { applyMigrations } from "./db"
import { closePool, execute, getPool, query, queryOne } from "./database"
import {
  deleteKycDocumentFile,
  getKycApplicationById,
  getKycPublicStateForUser,
  getPendingKycApplicationForUser,
  listKycApplications,
  submitKycApplication,
  toAdminKycApplication,
  type CabinetKycApplication,
} from "./cabinet-kyc"

const key = "test-user/test-application/document.bin"

test("KYC only acknowledges a removed file or verified absence on available storage", async (t) => {
  const previous = process.env.KYC_STORAGE_ROOT
  const base = path.resolve("mock-kyc-storage")
  process.env.KYC_STORAGE_ROOT = base
  t.after(() => {
    if (previous === undefined) delete process.env.KYC_STORAGE_ROOT
    else process.env.KYC_STORAGE_ROOT = previous
  })

  const logs = t.mock.method(console, "error", () => {})
  const stat = t.mock.method(fs, "stat", async () => ({ isDirectory: () => true }))
  t.mock.method(fs, "lstat", async (file: string) => {
    if (file === path.join(base, key)) throw Object.assign(new Error(), { code: "ENOENT" })
    return { isDirectory: () => true, dev: 1, ino: 2 }
  })
  const removeDir = t.mock.method(fs, "rmdir", async () => {})
  const unlink = t.mock.method(fs, "unlink", async () => {
    throw Object.assign(new Error(key), { code: "EACCES" })
  })
  assert.equal(await deleteKycDocumentFile(key), false)
  assert.equal(removeDir.mock.callCount(), 0)
  assert.equal(JSON.stringify(logs.mock.calls).includes(key), false)
  assert.equal(await deleteKycDocumentFile("../invalid/document.bin"), false)
  assert.equal(unlink.mock.callCount(), 1)

  unlink.mock.mockImplementation(async () => {})
  assert.equal(await deleteKycDocumentFile(key), true)
  assert.equal(unlink.mock.calls[1].arguments[0], path.join(base, key))
  unlink.mock.mockImplementation(async () => { throw Object.assign(new Error(), { code: "ENOENT" }) })
  assert.equal(await deleteKycDocumentFile(key), true)
  stat.mock.mockImplementation(async () => { throw Object.assign(new Error(), { code: "ENOENT" }) })
  assert.equal(await deleteKycDocumentFile(key), false)
  assert.equal(unlink.mock.callCount(), 3)
})

test("KYC pending cleanup is visible to staff without revealing a document or its key", () => {
  const row = {
    status: "approved",
    documentStorageKey: key,
    documentDeletedAt: null,
    passportSeries: "0000",
    passportNumber: "000000",
  } as CabinetKycApplication
  const result = toAdminKycApplication(row)
  assert.equal(result.hasDocument, false)
  assert.equal(result.documentCleanupPending, true)
  assert.equal(result.documentDeletedAt, null)
  assert.equal(result.passportSeries, null)
  assert.equal(result.passportNumber, null)
  assert.equal("documentStorageKey" in result, false)
  assert.equal(toAdminKycApplication({ ...row, status: "pending" }).hasDocument, true)
  assert.equal(toAdminKycApplication({ ...row, documentStorageKey: null, documentDeletedAt: "now" }).documentCleanupPending, false)
})

test("Решение KYC и календарная дата рождения", async t => {
  const saved = { DATABASE_URL: process.env.DATABASE_URL, TZ: process.env.TZ, KYC_STORAGE_ROOT: process.env.KYC_STORAGE_ROOT }
  process.env.DATABASE_URL = "postgresql://test@127.0.0.1:1/isolated"
  process.env.KYC_STORAGE_ROOT = path.resolve("mock-kyc-storage")
  const db = await PGlite.create({ extensions: { citext } })
  const token = createSession()
  t.after(async () => {
    destroySession(token)
    await closePool()
    await db.close()
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })

  const trace: string[] = []
  async function run(sql: string, values: unknown[] = []) {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    if (sql === "COMMIT" || sql === "ROLLBACK") trace.push(sql)
    if (sql.includes("INSERT INTO cabinet_kyc_audit_log")) trace.push("audit")
    if (sql.includes("INSERT INTO cabinet_notifications")) trace.push("notification")
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  // PGlite обслуживает одну сессию. Занимаем её до конца транзакции каждого запроса.
  let tail = Promise.resolve()
  async function acquire() {
    const previous = tail
    let release!: () => void
    tail = new Promise<void>(resolve => { release = resolve })
    await previous
    return release
  }
  const pool = getPool()
  t.mock.method(pool, "connect", async () => ({ query: run, release: await acquire() }))
  t.mock.method(pool, "query", async (sql: string, values: unknown[] = []) => {
    if (sql.includes("WITH picked AS (") && sql.includes("notification_outbox")) return { rows: [], rowCount: 0 }
    const release = await acquire()
    try { return await run(sql, values) } finally { release() }
  })
  t.mock.method(globalThis, "fetch", async () => assert.fail("Сеть в тесте отключена"))
  t.mock.method(Socket.prototype, "connect", () => assert.fail("Сеть в тесте отключена"))
  await applyMigrations()

  const decide = (id: string, action: "approve" | "reject") => review(
    new NextRequest("https://example.invalid/api/admin/kyc/" + id, {
      method: "POST", headers: { cookie: ADMIN_SESSION_COOKIE + "=" + token, "content-type": "application/json" },
      body: JSON.stringify({ action, reason: "Нужен новый документ" }),
    }),
    { params: Promise.resolve({ id }) }
  )
  const setup = async (id: string, birthDate = "2000-02-01") => {
    await execute(`INSERT INTO cabinet_users(id, email, password_hash, created_at, kyc_status)
      VALUES (?, ?, '-', NOW(), 'pending')`, [id, id + "@example.invalid"])
    await execute(`INSERT INTO cabinet_kyc_applications(id, user_id, last_name, first_name, birth_date, consent_kyc_at)
      VALUES (?, ?, 'Test', 'Artist', ?, NOW())`, [id, id, birthDate])
  }

  for (const first of ["approve", "reject"] as const) {
    await t.test("два запроса, первым идёт " + first, async () => {
      await setup(first)
      trace.length = 0
      const approve = first === "approve"
      const results = await Promise.all([decide(first, first), decide(first, approve ? "reject" : "approve")])
      assert.deepEqual(results.map(r => r.status), [200, 409])
      assert.equal((await getKycApplicationById(first))?.status, approve ? "approved" : "rejected")
      const user = await getCabinetUserById(first)
      assert.equal(user?.kycStatus, approve ? "verified" : "rejected")
      assert.equal(user?.kycBirthDate, approve ? "2000-02-01" : null)
      assert.equal(user?.kycRejectionReason ?? null, approve ? null : "Нужен новый документ")
      assert.deepEqual(await query("SELECT action FROM cabinet_kyc_audit_log WHERE application_id = ?", [first]), [{ action: first }])
      assert.deepEqual(await query("SELECT title FROM cabinet_notifications WHERE entity_id = ?", [first]),
        [{ title: approve ? "Верификация пройдена" : "Верификация отклонена" }])
      assert.ok(trace.indexOf("audit") < trace.indexOf("COMMIT") && trace.indexOf("COMMIT") < trace.indexOf("notification"))
    })
  }

  await t.test("нулевое обновление заявки даёт 409, сбой профиля откатывает решение", async () => {
    await setup("skip")
    await setup("rollback")
    await db.exec(`CREATE FUNCTION skip_update() RETURNS TRIGGER AS $$ BEGIN RETURN NULL; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER skip_application BEFORE UPDATE ON cabinet_kyc_applications FOR EACH ROW
        WHEN (OLD.id = 'skip') EXECUTE FUNCTION skip_update();
      CREATE TRIGGER skip_profile BEFORE UPDATE ON cabinet_users FOR EACH ROW
        WHEN (OLD.id = 'rollback') EXECUTE FUNCTION skip_update();`)
    trace.length = 0
    assert.equal((await decide("missing", "reject")).status, 404)
    assert.equal((await decide("skip", "approve")).status, 409)
    assert.equal((await decide("skip", "reject")).status, 409)
    await assert.rejects(decide("rollback", "approve"), /KYC profile was not updated/)
    for (const id of ["skip", "rollback"]) {
      assert.equal((await getCabinetUserById(id))?.kycStatus, "pending")
      assert.equal((await getKycApplicationById(id))?.status, "pending")
    }
    assert.ok(trace.includes("ROLLBACK") && !trace.includes("notification") && !trace.includes("audit"))
  })

  for (const zone of ["UTC", "Europe/Moscow", "America/Los_Angeles", "Pacific/Kiritimati"]) {
    await t.test("календарные даты в " + zone, async () => {
      process.env.TZ = zone
      await db.exec("SET TIME ZONE '" + zone + "'")
      for (const birthDate of ["2000-01-01", "2000-02-01", "2000-02-29"]) {
        const id = zone.replace("/", "-") + birthDate
        await setup(id, birthDate)
        assert.equal((await getPendingKycApplicationForUser(id))?.birthDate, birthDate)
        assert.equal((await listKycApplications({ status: "pending" })).find(a => a.id === id)?.birthDate, birthDate)
        const response = await decide(id, "approve")
        assert.equal(response.status, 200)
        assert.equal((await response.json()).application.birthDate, birthDate)
        const user = (await getCabinetUserByEmail(id + "@example.invalid"))!
        assert.equal((await getKycPublicStateForUser(user)).application?.birthDate, birthDate)
        assert.equal(user.kycBirthDate, birthDate)
        assert.equal((await getAllCabinetUsers()).find(u => u.id === id)?.kycBirthDate, birthDate)
        assert.equal((await queryOne("SELECT kyc_birth_date::text AS day FROM cabinet_users WHERE id = ?", [id]))?.day, birthDate)
      }
    })
  }

  await t.test("повторная отправка из двух вкладок сохраняет только один документ", async t => {
    t.mock.method(fs, "stat", async () => ({ isDirectory: () => true }))
    t.mock.method(fs, "mkdir", async () => {})
    const write = t.mock.method(fs, "writeFile", async () => {})
    await execute("INSERT INTO cabinet_users(id, email, password_hash, created_at) VALUES ('new','new@example.invalid','-',NOW())")
    const user = (await getCabinetUserById("new"))!
    const submit = () => submitKycApplication({
      user, lastName: "Test", firstName: "Artist", birthDate: "2000-02-29",
      passportSeries: "0000", passportNumber: "000000", documentBuffer: Buffer.from([0xff, 0xd8, 0xff]),
    })
    const results = await Promise.all([submit(), submit()])
    assert.deepEqual(results.map(r => r.ok ? 200 : r.status), [200, 409])
    assert.equal(write.mock.callCount(), 1)
    assert.equal((await query("SELECT id FROM cabinet_kyc_applications WHERE user_id = 'new'")).length, 1)
  })
})
