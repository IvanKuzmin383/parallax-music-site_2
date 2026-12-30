import assert from "node:assert/strict"
import { promises as fs } from "node:fs"
import path from "node:path"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { GET as list, POST as upload } from "../app/api/cabinet/tools/mastering/files/route"
import { GET as download } from "../app/api/cabinet/tools/mastering/files/[id]/download/route"
import { POST as consume } from "../app/api/cabinet/tools/mastering/consume/route"
import { CABINET_SESSION_COOKIE, createCabinetSession } from "./cabinet-auth"
import { closePool, execute, getPool, query, queryOne } from "./database"
import { applyMigrations } from "./db"
import { getMasteringStorageDir } from "./tools-mastering-storage"

test("WAV и списание скачивания онлайн-мастеринга", async t => {
  const saved = process.env
  const root = process.cwd()
  const dir = await fs.mkdtemp(path.join(root, "_tmp_test_master_save_"))
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => {
    process.env = saved
    await closePool()
    await db.close()
    if (path.dirname(dir) !== root || !path.basename(dir).startsWith("_tmp_test_master_save_")) throw new Error("Unexpected test path")
    await fs.rm(dir, { recursive: true, force: true })
  })
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated", TMPDIR: dir, TMP: dir, TEMP: dir }
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  // Один сеанс PGlite. Не смешиваем команды двух конкурирующих транзакций.
  let tail = Promise.resolve()
  let loseCommitResponse = false
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => {
    const previous = tail
    let release!: () => void
    tail = new Promise<void>(resolve => { release = resolve })
    await previous
    return {
      release,
      async query(sql: string, args?: unknown[]) {
        const result = await run(sql, args)
        if (loseCommitResponse && sql === "COMMIT") {
          loseCommitResponse = false
          throw new Error("lost commit response")
        }
        return result
      },
    }
  })
  await applyMigrations()
  const access = fs.access.bind(fs)
  t.mock.method(fs, "access", async (file: string) => {
    if (file === "/data") throw Object.assign(new Error("no shared data"), { code: "ENOENT" })
    return access(file)
  })
  const mockCwd = t.mock.method(process, "cwd", () => dir)
  const filesDir = await getMasteringStorageDir("first")
  mockCwd.mock.restore()
  assert.equal(filesDir, path.join(dir, "data", "uploads", "tools-mastering", "first"))
  await execute(`INSERT INTO cabinet_users (id,email,password_hash,created_at,tools_mastering_free_used,tools_mastering_credits)
     VALUES ('first','first@example.invalid','-',NOW(),TRUE,1), ('other','other@example.invalid','-',NOW(),FALSE,1)`)
  const url = "https://example.invalid/api/cabinet/tools/mastering/files"
  const headers = (id: string) => ({ cookie: CABINET_SESSION_COOKIE + "=" + createCabinetSession(id + "@example.invalid") })
  const wav = Buffer.from("524946462600000057415645666d7420100000000100010044ac0000885801000200100064617461020000000000", "hex")
  const saveBytes = async (user: string, bytes: Buffer) => {
    const form = new FormData()
    form.append("file", new Blob([new Uint8Array(bytes)], { type: "audio/wav" }), "Песня_master.wav")
    form.append("fileName", "Песня_master.wav")
    const response = await upload(new NextRequest(url, { method: "POST", headers: headers(user), body: form }))
    return { status: response.status, data: await response.json() }
  }
  const save = (user: string, sample = 0) => {
    const bytes = Buffer.from(wav)
    bytes.writeInt16LE(sample, 44)
    return saveBytes(user, bytes)
  }
  const account = (id: string) => queryOne("SELECT tools_mastering_free_used AS free, tools_mastering_credits AS credits FROM cabinet_users WHERE id = ?", [id])
  const items = async (user: string) => (await (await list(new NextRequest(url, { headers: headers(user) }))).json()).items
  const get = (id: string, owner = "first") => download(new NextRequest(url, { headers: headers(owner) }), { params: Promise.resolve({ id }) })

  await t.test("повреждённый WAV не создаёт запись и не расходует кредит или бесплатную попытку", async () => {
    const partialFrame = Buffer.from(wav)
    partialFrame.writeUInt32LE(1, 40)
    const noRate = Buffer.from(wav)
    noRate.writeUInt32LE(0, 24)
    for (const invalid of [Buffer.alloc(64), wav.subarray(0, -1), partialFrame, noRate]) {
      assert.equal((await saveBytes("first", invalid)).status, 400)
      assert.equal((await saveBytes("other", invalid)).status, 400)
    }
    assert.deepEqual(await account("first"), { free: true, credits: 1 })
    assert.deepEqual(await account("other"), { free: false, credits: 1 })
    assert.deepEqual(await query("SELECT id FROM tools_mastering_files"), [])
  })

  await t.test("сбой выдачи после списания откатывает и кредит, и бесплатную попытку", async () => {
    await db.exec(`CREATE FUNCTION suppress_ready() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.state = 'ready' THEN RETURN NULL; END IF; RETURN NEW; END $$;
      CREATE TRIGGER suppress_ready BEFORE UPDATE ON tools_mastering_files FOR EACH ROW EXECUTE FUNCTION suppress_ready();`)
    try {
      assert.equal((await save("first")).status, 500)
      assert.equal((await save("other")).status, 500)
      assert.deepEqual(await account("first"), { free: true, credits: 1 })
      assert.deepEqual(await account("other"), { free: false, credits: 1 })
      assert.deepEqual(await items("first"), [])
      assert.deepEqual(await query("SELECT id FROM tools_mastering_files"), [])
      assert.deepEqual(await fs.readdir(filesDir), [])
    } finally {
      await db.exec("DROP TRIGGER suppress_ready ON tools_mastering_files")
    }
  })

  await t.test("без подтверждения резерва в БД запись WAV не начинается", async sub => {
    await db.exec(`CREATE FUNCTION suppress_pending() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RETURN NULL; END $$;
      CREATE TRIGGER suppress_pending BEFORE INSERT ON tools_mastering_files FOR EACH ROW EXECUTE FUNCTION suppress_pending();`)
    const copy = sub.mock.method(fs, "copyFile")
    try {
      assert.equal((await save("first")).status, 500)
      assert.equal(copy.mock.callCount(), 0)
      assert.equal((await account("first"))!.credits, 1)
      assert.deepEqual(await fs.readdir(filesDir), [])
    } finally {
      await db.exec("DROP TRIGGER suppress_pending ON tools_mastering_files")
    }
  })

  await t.test("совпадение имени на диске не удаляет существующий WAV", async sub => {
    const original = fs.copyFile.bind(fs)
    let occupied = ""
    sub.mock.method(fs, "copyFile", async (source: string, destination: string, mode: number) => {
      occupied = destination
      await fs.writeFile(destination, "existing", { flag: "wx" })
      await original(source, destination, mode)
    })
    assert.equal((await save("first")).status, 500)
    assert.equal(path.dirname(occupied), filesDir)
    assert.equal(await fs.readFile(occupied, "utf8"), "existing")
    assert.deepEqual(await query("SELECT id FROM tools_mastering_files"), [])
    assert.equal((await account("first"))!.credits, 1)
    await fs.unlink(occupied)
  })

  await t.test("ошибка записи на диск не расходует кредит, незавершённый файл недоступен", async () => {
    let hiddenStatus: number | undefined
    let visibleItems: unknown
    const copy = t.mock.method(fs, "copyFile", async () => {
      const row = await queryOne("SELECT id FROM tools_mastering_files WHERE state = 'pending'")
      if (row) hiddenStatus = (await get(row.id)).status
      visibleItems = await items("first")
      throw Object.assign(new Error("disk full"), { code: "ENOSPC" })
    })
    try {
      assert.equal((await save("first")).status, 500)
      assert.equal(copy.mock.callCount(), 1)
      assert.equal(hiddenStatus, 404)
      assert.deepEqual(visibleItems, [])
      assert.equal((await account("first"))!.credits, 1)
      assert.deepEqual(await query("SELECT id FROM tools_mastering_files"), [])
    } finally {
      copy.mock.restore()
    }
  })

  await t.test("потеря ответа COMMIT сохраняет скачивание и повтор возвращает этот же файл при нуле кредитов", async () => {
    loseCommitResponse = true
    assert.equal((await save("first")).status, 500)
    const saved = await items("first")
    assert.equal(saved.length, 1)
    assert.equal(saved[0].used, "credit")
    assert.equal(saved[0].fileName, "Песня_master.wav")
    assert.equal((await account("first"))!.credits, 0)
    const retry = await save("first")
    assert.equal(retry.status, 200)
    assert.equal(retry.data.reused, true)
    assert.equal(retry.data.file.id, saved[0].id)
    assert.equal(retry.data.file.expiresAt, saved[0].expiresAt)
    assert.equal((await save("first", 1)).status, 402)
    assert.equal((await get(saved[0].id, "other")).status, 404)
    const response = await get(saved[0].id)
    assert.equal(response.status, 200)
    assert.match(response.headers.get("content-disposition")!, /filename\*=UTF-8''%D0%9F/)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), wav)
    assert.equal((await fs.readdir(filesDir)).length, 1)
  })

  await t.test("два запроса одного WAV дают один результат, одинаковый файл другого артиста не засчитывается", async () => {
    const responses = await Promise.all([save("other"), save("other")])
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 201])
    assert.equal(responses[0].data.file.id, responses[1].data.file.id)
    assert.equal(responses[0].data.file.used, "free")
    assert.deepEqual(await account("other"), { free: true, credits: 1 })
    assert.equal((await items("other")).length, 1)
    assert.equal((await query("SELECT id FROM tools_mastering_files WHERE state = 'pending'")).length, 0)
    assert.equal((await consume(new NextRequest(url, { method: "POST", headers: headers("other") }))).status, 410)
    assert.equal((await account("other"))!.credits, 1)
    assert.equal((await save("other", 2)).status, 201)
    assert.equal((await account("other"))!.credits, 0)
    assert.deepEqual(await fs.readdir(path.join(dir, "parallax-multipart")), [])
  })

  await t.test("стерео 48 кГц сохраняется, подмена WAV того же размера не выдаётся", async sub => {
    sub.mock.method(console, "error", () => {})
    await execute("INSERT INTO cabinet_users (id,email,password_hash,created_at) VALUES ('stereo','stereo@example.invalid','-',NOW())")
    const stereo = Buffer.concat([wav, Buffer.alloc(2)])
    stereo.writeUInt32LE(stereo.length - 8, 4)
    stereo.writeUInt16LE(2, 22)
    stereo.writeUInt32LE(48000, 24)
    stereo.writeUInt32LE(192000, 28)
    stereo.writeUInt16LE(4, 32)
    stereo.writeUInt32LE(4, 40)
    const saved = await saveBytes("stereo", stereo)
    assert.equal(saved.status, 201)
    const { id } = saved.data.file
    const download = () => get(id, "stereo")
    assert.equal((await download()).status, 200)
    const row = await queryOne("SELECT storage_name FROM tools_mastering_files WHERE id=?", [id])
    const location = path.join(await getMasteringStorageDir("stereo"), row!.storage_name)
    stereo.writeInt16LE(7, 44)
    await fs.writeFile(location, stereo)
    assert.equal((await download()).status, 503)
    await fs.truncate(location, 12)
    assert.equal((await download()).status, 503)
    assert.deepEqual(await account("stereo"), { free: true, credits: 0 })
  })
})
