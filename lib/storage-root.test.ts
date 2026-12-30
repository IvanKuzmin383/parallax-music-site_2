import assert from "node:assert/strict"
import fs from "node:fs/promises"
import { Socket } from "node:net"
import path from "node:path"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { GET as cleanupKyc } from "../app/api/cron/kyc-cleanup/route"
import { getKycApplicationById, submitKycApplication } from "./cabinet-kyc"
import { getCabinetUserById } from "./cabinet-users"
import { closePool, execute, getPool, query } from "./database"
import { applyMigrations } from "./db"
import { storageRoot } from "./storage-root"
import { deleteTrack, getAudioDir, getCoversDir } from "./tracks"
import { createUploadDraft, deleteUploadDraft, expireOverdueUploadDrafts, getUploadDraftById, getUploadDraftsDir } from "./upload-drafts"

test("Общий /data выбирается один раз, ошибка доступа не включает локальную папку", async t => {
  const saved = process.env
  process.env = { NODE_ENV: "test" }
  t.after(() => { process.env = saved })
  const access = t.mock.method(fs, "access", async () => { throw Object.assign(new Error(), { code: "EACCES" }) })
  const uploads = storageRoot("uploads")
  const kyc = storageRoot("kyc")
  await assert.rejects(uploads(), /unavailable/)
  access.mock.mockImplementation(async () => {})
  const directory = async () => ({ dev: 1, ino: 2, isDirectory: () => true })
  const stat = t.mock.method(fs, "stat", directory)
  assert.equal(await uploads(), "/data/uploads")
  stat.mock.mockImplementation(async () => { throw Object.assign(new Error(), { code: "ENOENT" }) })
  await assert.rejects(kyc(), /unavailable/)
  await assert.rejects(uploads(), /unavailable/)
  stat.mock.mockImplementation(directory)
  assert.equal(await kyc(), "/data/kyc")
})

test("Хранилища и повтор очистки после отказа", async t => {
  const saved = process.env
  const base = process.cwd()
  const dir = await fs.mkdtemp(path.join(base, "_tmp_test_storage_"))
  const kyc = path.join(dir, "documents")
  const uploads = path.join(dir, "media")
  process.env = {
    NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated", CRON_SECRET: "test-only",
    KYC_STORAGE_ROOT: kyc, UPLOADS_STORAGE_ROOT: uploads,
  }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    await db.close()
    process.env = saved
    assert.equal(path.dirname(dir), base)
    assert.ok(path.basename(dir).startsWith("_tmp_test_storage_"))
    await fs.rm(dir, { recursive: true, force: true })
  })
  const pool = getPool()
  let failUpdate = false
  const run = async (sql: string, values: unknown[] = []) => {
    if (failUpdate && sql.includes("UPDATE cabinet_kyc_applications")) throw new Error("test database failure")
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  t.mock.method(Socket.prototype, "connect", () => assert.fail("Сеть в тесте отключена"))
  t.mock.method(globalThis, "fetch", async () => assert.fail("Сеть в тесте отключена"))
  t.mock.method(console, "error", () => {})
  await applyMigrations()

  await t.test("Явный корень не создаётся и не подменяется. Временная замена папки блокирует запись", async () => {
    await assert.rejects(getAudioDir(), /unavailable/)
    await assert.rejects(fs.stat(uploads), { code: "ENOENT" })
    await fs.mkdir(uploads)
    assert.equal(await getAudioDir(), path.join(uploads, "audio"))
    await fs.rename(uploads, uploads + "-offline")
    await fs.mkdir(uploads)
    await assert.rejects(getCoversDir(), /unavailable/)
    assert.deepEqual(await fs.readdir(uploads), [])
    await fs.rmdir(uploads)
    await fs.rename(uploads + "-offline", uploads)
    assert.equal(await getCoversDir(), path.join(uploads, "covers"))
  })

  await t.test("При недоступности каталога аудио трек остаётся в БД", async () => {
    const audio = await getAudioDir()
    const wav = path.join(audio, "test.wav")
    await fs.writeFile(wav, "test")
    await execute(`INSERT INTO tracks(id,user_id,track_name,artist_name,genre,cover_path,audio_path,status,created_at,updated_at)
      VALUES ('track','user','Track','Artist','Other','',?,'draft',NOW(),NOW())`, [wav])
    await fs.rename(audio, audio + "-offline")
    await assert.rejects(deleteTrack("track"))
    assert.deepEqual(await query("SELECT id FROM tracks"), [{ id: "track" }])
    await fs.rename(audio + "-offline", audio)
    assert.equal(await deleteTrack("track"), true)
    await assert.rejects(fs.stat(wav), { code: "ENOENT" })
  })

  await t.test("Утрата папки черновиков откатывает истечение срока до восстановления", async () => {
    const drafts = await getUploadDraftsDir()
    const file = path.join(drafts, "track.wav")
    await fs.writeFile(file, "test")
    const draft = await createUploadDraft({
      userId: "test", kind: "single", status: "collecting", payload: { addons: {} },
      audioRelPath: "track.wav", expiresInDays: -1,
    })
    await fs.rename(drafts, drafts + "-offline")
    await assert.rejects(expireOverdueUploadDrafts(), /Не удалось удалить/)
    await assert.rejects(deleteUploadDraft(draft.id))
    assert.equal((await getUploadDraftById(draft.id))?.status, "collecting")
    await assert.rejects(fs.stat(drafts), { code: "ENOENT" })
    await fs.rename(drafts + "-offline", drafts)
    assert.deepEqual((await expireOverdueUploadDrafts()).map(d => d.id), [draft.id])
    await assert.rejects(fs.stat(file), { code: "ENOENT" })
  })

  const marker = path.join(kyc, ".parallax-storage-id")
  const owner = "test-user"
  const app = "test-application"
  const key = owner + "/" + app + "/document.bin"
  const job = owner + "/test-job/document.bin"
  const file = path.join(kyc, key)
  const reserved = path.join(kyc, job)
  const cron = async (status: number) => {
    const response = await cleanupKyc(new NextRequest("https://example.invalid/", {
      headers: { authorization: "Bearer test-only" },
    }))
    assert.equal(response.status, status)
    return response.json()
  }
  const pending = async () => {
    const row = await getKycApplicationById(app)
    assert.equal(row?.documentStorageKey, key)
    assert.equal(row?.documentDeletedAt, null)
    assert.deepEqual(await query("SELECT storage_key FROM cabinet_kyc_document_cleanup"), [{ storage_key: job }])
    await execute("UPDATE cabinet_kyc_document_cleanup SET retry_at = NOW()")
  }
  await t.test("Недоступный том не приводит к записи документа или заявки", async () => {
    process.env.KYC_STORAGE_ID = "test-volume"
    await fs.mkdir(kyc)
    await execute("INSERT INTO cabinet_users(id,email,password_hash,created_at) VALUES (?, 'test@example.invalid','-',NOW())", [owner])
    const result = await submitKycApplication({
      user: (await getCabinetUserById(owner))!, lastName: "Test", firstName: "Artist", birthDate: "2000-02-29",
      passportSeries: "0000", passportNumber: "000000", documentBuffer: Buffer.from([0xff, 0xd8, 0xff]),
    })
    assert.equal(result.ok, false)
    assert.deepEqual(await fs.readdir(kyc), [])
    assert.deepEqual(await query("SELECT id FROM cabinet_kyc_applications"), [])
    assert.deepEqual(await query("SELECT storage_key FROM cabinet_kyc_document_cleanup"), [])
  })

  await t.test("Проверка маркера и каталога заявки защищает ключи и очередь очистки", async () => {
    await execute(`INSERT INTO cabinet_kyc_applications
      (id,user_id,status,last_name,first_name,birth_date,consent_kyc_at,reviewed_at,document_storage_key)
      VALUES (?,?,'approved','Test','Artist','2000-01-01',NOW(),NOW() - INTERVAL '2 hours',?)`, [app, owner, key])
    await execute("INSERT INTO cabinet_kyc_document_cleanup(storage_key) VALUES (?)", [job])
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.mkdir(path.dirname(reserved))
    await fs.writeFile(file, "test document")
    await fs.writeFile(reserved, "test job")
    await fs.writeFile(marker, "wrong")
    assert.deepEqual(await cron(503), { ok: false, cleaned: 0, failed: 2 })
    await pending()
    await fs.writeFile(marker, "test-volume\n")
    await fs.rename(path.join(kyc, owner), path.join(kyc, "offline"))
    assert.deepEqual(await cron(503), { ok: false, cleaned: 0, failed: 2 })
    await pending()
    await fs.rename(path.join(kyc, "offline"), path.join(kyc, owner))
    assert.equal(await fs.readFile(file, "utf8"), "test document")
    assert.equal(await fs.readFile(reserved, "utf8"), "test job")
  })

  await t.test("Сбой БД после unlink допускает повтор, затем пустые папки удаляются", async () => {
    failUpdate = true
    await cron(500)
    failUpdate = false
    await pending()
    await assert.rejects(fs.stat(file), { code: "ENOENT" })
    assert.deepEqual(await cron(200), { ok: true, cleaned: 2, failed: 0 })
    assert.ok((await getKycApplicationById(app))?.documentDeletedAt)
    assert.deepEqual(await query("SELECT storage_key FROM cabinet_kyc_document_cleanup"), [])
    assert.deepEqual(await fs.readdir(kyc), [".parallax-storage-id"])
    assert.deepEqual(await cron(200), { ok: true, cleaned: 0, failed: 0 })
  })
})
