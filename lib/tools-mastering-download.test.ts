import assert from "node:assert/strict"
import { promises as fs } from "node:fs"
import path from "node:path"
import test from "node:test"
import { NextRequest } from "next/server"
import { GET } from "../app/api/cabinet/tools/mastering/files/[id]/download/route"
import { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } from "./cabinet-auth"
import { closePool, getPool } from "./database"

test("Повторное скачивание WAV онлайн-мастеринга", async (t) => {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const user = { id: "artist-test", email: "artist@example.invalid" }
  const session = createCabinetSession(user.email)
  t.after(async () => {
    destroyCabinetSession(session)
    await closePool()
    process.env = saved
  })

  // WAV с одним отсчётом тишины, PCM 16 бит, 44,1 кГц.
  const wav = Buffer.from(
    "524946462600000057415645666d7420100000000100010044ac0000885801000200100064617461020000000000",
    "hex",
  )
  const file = {
    id: "master-test",
    user_id: user.id,
    file_name: "Track_master.wav",
    storage_name: "473ab08d-1d97-4cfb-a227-722bde9026db.wav",
    size_bytes: wav.length,
    used: "credit",
    state: "ready",
    volume: "fixture:1:2" as string | null,
    expires_at: "2030-01-15T12:00:00Z",
  }
  const blocked = () => { throw new Error("Сеть в тесте отключена") }
  t.mock.method(globalThis, "fetch", blocked)
  t.mock.method(getPool(), "connect", blocked)
  t.mock.method(getPool(), "query", async (sql: string, values: unknown[]) => {
    if (/FROM cabinet_users/i.test(sql)) {
      assert.deepEqual(values, [user.email])
      return { rows: [user] }
    }
    assert.match(sql, /^\s*SELECT\b[\s\S]*\bFROM tools_mastering_files/i)
    assert.equal(values[1], user.id)
    return { rows: values[0] === file.id ? [file] : [] }
  })
  const mkdir = t.mock.method(fs, "mkdir", async () => {})
  const unlink = t.mock.method(fs, "unlink", async () => {})
  t.mock.method(fs, "access", async (file: string) => {
    if (file === "/data") throw Object.assign(new Error("no shared data"), { code: "ENOENT" })
  })
  const realpath = t.mock.method(fs, "realpath", async () => "fixture")
  const entry = {
    isFile: () => true,
    nlink: BigInt(1),
    dev: BigInt(1),
    ino: BigInt(3),
    size: BigInt(wav.length),
  }
  const fileStat = t.mock.fn(async () => entry)
  const stat = t.mock.method(fs, "lstat", async (name: string) => path.basename(name) === file.storage_name ? fileStat() : ({
    isDirectory: () => true,
    isSymbolicLink: () => false,
    dev: BigInt(1),
    ino: BigInt(2),
  }))
  const read = t.mock.fn(async () => wav)
  const opened = t.mock.fn(async () => entry)
  const close = t.mock.fn(async () => {})
  const open = t.mock.method(fs, "open", async (name: string) => {
    assert.equal(path.basename(name), file.storage_name)
    return { stat: opened, readFile: read, close }
  })
  const download = (id = file.id) => GET(
    new NextRequest(`https://example.invalid/api/cabinet/tools/mastering/files/${id}/download`, {
      headers: { Cookie: `${CABINET_SESSION_COOKIE}=${session}` },
    }),
    { params: Promise.resolve({ id }) },
  )

  for (const name of ["Песня_master.wav", "Новый трек 01.wav", "My Track.wav", "Track_master.wav"]) {
    await t.test(name, async () => {
      file.file_name = name
      const response = await download()
      assert.equal(response.status, 200)
      assert.equal(response.headers.get("content-type"), "audio/wav")
      assert.equal(response.headers.get("content-length"), String(wav.length))
      assert.equal(response.headers.get("cache-control"), "private, no-store")
      const disposition = response.headers.get("content-disposition") ?? ""
      assert.match(disposition, /^attachment; filename="[\w. -]+\.wav"; filename\*=UTF-8''[\x21-\x7e]+$/)
      assert.equal(decodeURIComponent(disposition.split("UTF-8''")[1]), name)
      if (name.includes(" ")) assert.match(disposition, /%20/)
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), wav)
    })
  }

  await t.test("Нет записи или истёк срок хранения", async () => {
    const calls = read.mock.callCount()
    assert.equal((await download("expired")).status, 404)
    assert.equal(read.mock.callCount(), calls)
  })
  await t.test("При недоступном или изменившемся томе нет чтения WAV", async (sub) => {
    sub.mock.method(console, "error", () => {})
    const calls = read.mock.callCount()
    stat.mock.mockImplementationOnce(async () => { throw Object.assign(new Error(), { code: "ENOENT" }) })
    assert.equal((await download()).status, 503)
    file.volume = "fixture:3:4"
    assert.equal((await download()).status, 503)
    assert.equal(read.mock.callCount(), calls)
  })
  await t.test("Ссылки и подмена между проверкой и открытием исключают чтение", async sub => {
    sub.mock.method(console, "error", () => {})
    file.volume = "fixture:1:2"
    const reads = read.mock.callCount()
    const opens = open.mock.callCount()
    for (const invalid of [{ ...entry, isFile: () => false }, { ...entry, nlink: BigInt(2) }]) {
      fileStat.mock.mockImplementationOnce(async () => invalid)
      assert.equal((await download()).status, 503)
    }
    assert.equal(open.mock.callCount(), opens)
    opened.mock.mockImplementationOnce(async () => ({ ...entry, ino: BigInt(4) }))
    assert.equal((await download()).status, 503)
    assert.equal(read.mock.callCount(), reads)
    assert.equal(close.mock.callCount(), open.mock.callCount())
  })
  await t.test("Старый WAV без идентификатора тома по-прежнему скачивается", async () => {
    file.volume = null
    const response = await download()
    assert.equal(response.status, 200)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), wav)
  })
  await t.test("Отключение тома во время чтения не выдаётся за отсутствие файла", async (sub) => {
    sub.mock.method(console, "error", () => {})
    read.mock.mockImplementationOnce(async () => {
      realpath.mock.mockImplementationOnce(async () => "other")
      throw Object.assign(new Error(), { code: "ENOENT" })
    })
    assert.equal((await download()).status, 503)
  })
  for (const [code, status] of [["ENOENT", 404], ["EIO", 500], ["EACCES", 500]] as const) {
    await t.test(`Ошибка чтения ${code} возвращает ${status}`, async (sub) => {
      sub.mock.method(console, "error", () => {})
      read.mock.mockImplementationOnce(async () => { throw Object.assign(new Error("storage"), { code }) })
      const response = await download()
      assert.equal(response.status, status)
      assert.equal(response.headers.get("content-disposition"), null)
    })
  }
  assert.equal(mkdir.mock.callCount(), 0)
  assert.equal(unlink.mock.callCount(), 0)
})
