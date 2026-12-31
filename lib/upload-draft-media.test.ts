import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { POST as adminAudio } from "../app/api/admin/upload-drafts/[id]/audio/route"
import { POST as edit } from "../app/api/cabinet/tracks/[trackId]/edit-draft/route"
import { POST as create } from "../app/api/cabinet/upload-drafts/route"
import { PATCH as patch } from "../app/api/cabinet/upload-drafts/[id]/route"
import { POST as albumAudio } from "../app/api/cabinet/upload-drafts/[id]/album-audio/route"
import { ADMIN_SESSION_COOKIE, createSession, destroySession } from "./auth"
import { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } from "./cabinet-auth"
import { closePool, getPool } from "./database"
import { applyMigrations } from "./db"
import { getUploadsBasePath } from "./tracks"
import {
  createUploadDraft, deleteUploadDraft, expireOverdueUploadDrafts,
  getUploadDraftById, getUploadDraftsDir, markUploadDraftFinalized,
} from "./upload-drafts"

test("Откат WAV в upload_drafts", async t => {
  const saved = process.env
  const root = process.cwd()
  const dir = await fs.mkdtemp(path.join(root, "_tmp_test_draft_wav_"))
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated", TMPDIR: dir, TMP: dir, TEMP: dir }
  const db = await PGlite.create({ extensions: { citext } })
  const email = "test@example.invalid"
  const token = createCabinetSession(email)
  const admin = createSession()
  t.after(async () => {
    destroyCabinetSession(token)
    destroySession(admin)
    process.env = saved
    await closePool()
    await db.close()
    assert.equal(path.dirname(dir), root)
    assert.ok(path.basename(dir).startsWith("_tmp_test_draft_wav_"))
    await fs.rm(dir, { recursive: true, force: true })
  })

  let fail = ""
  const run = async (sql: string, values: unknown[] = []) => {
    if (fail === "check" && sql.includes("SELECT 1 FROM upload_drafts")) throw new Error("check failed")
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    if (sql === "COMMIT" && fail === "commit") throw new Error("commit reply missing")
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })
  await applyMigrations()
  const cwd = t.mock.method(process, "cwd", () => dir)
  const access = t.mock.method(fs, "access", async () => { throw Object.assign(new Error("Нет общего хранилища"), { code: "ENOENT" }) })
  const uploads = await getUploadsBasePath()
  access.mock.restore()
  cwd.mock.restore()
  assert.equal(uploads, path.join(dir, "data", "uploads"))
  const drafts = await getUploadDraftsDir()
  await db.exec(`
    INSERT INTO cabinet_users(id, email, password_hash, created_at, first_name, last_name, phone,
      registration_address, kyc_status, subscription_name, subscription_expires_at)
    VALUES ('u','test@example.invalid','-',NOW(),'Иван','Тест','12345','Адрес','verified','Start',NOW()+interval '1 month');
    CREATE FUNCTION fail_draft() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'save failed'; END; $$ LANGUAGE plpgsql;
  `)
  async function rejectWrites(fn: () => Promise<void>) {
    await db.exec("CREATE TRIGGER broken BEFORE INSERT OR UPDATE ON upload_drafts FOR EACH ROW EXECUTE FUNCTION fail_draft()")
    const log = t.mock.method(console, "error", () => {})
    try {
      await fn()
    } finally {
      log.mock.restore()
      await db.exec("DROP TRIGGER broken ON upload_drafts")
    }
  }

  const wav = new Blob([Buffer.from("5249464634b1020057415645666d7420100000000100020044ac000010b10200040010006461746110b10200", "hex"), new Uint8Array(44100 * 4)])
  function request(method = "POST", useAdmin = false, claimed?: string) {
    const body = new FormData()
    body.set("payload", JSON.stringify({ addons: {} }))
    body.set("tempId", "a")
    if (claimed) body.set("audioRelPath", claimed)
    else body.set("audio", wav, "single.wav")
    const cookie = useAdmin ? ADMIN_SESSION_COOKIE + "=" + admin : CABINET_SESSION_COOKIE + "=" + token
    return new NextRequest("https://example.invalid/", { method, headers: { cookie }, body })
  }
  const target = (id: string) => ({ params: Promise.resolve({ id }) })
  const files = async () => (await fs.readdir(drafts)).sort()
  const read = (name: string) => fs.readFile(path.join(drafts, name), "utf8")
  const add = async (data: string) => {
    const name = randomUUID() + ".wav"
    await fs.writeFile(path.join(drafts, name), data)
    return name
  }
  const makeSingle = (audioRelPath: string) => createUploadDraft({
    userId: email, kind: "single", status: "collecting", payload: { addons: {} }, audioRelPath,
  })
  const makeAlbum = (audioRelPath: string) => createUploadDraft({
    userId: email, kind: "album", status: "collecting", payload: { addons: {}, albumTracks: [{ tempId: "a", audioRelPath }] },
  })

  await t.test("текстовая правка не обращается к хранилищу", async () => {
    const old = await add("old")
    const draft = await makeSingle(old)
    const mkdir = t.mock.method(fs, "mkdir", async () => { throw new Error("Хранилище недоступно") })
    try {
      const response = await patch(new NextRequest("https://example.invalid/", {
        method: "PATCH",
        headers: { cookie: CABINET_SESSION_COOKIE + "=" + token, "content-type": "application/json" },
        body: JSON.stringify({ payload: { trackName: "Новое название" } }),
      }), target(draft.id))
      assert.equal(response.status, 200)
      const updated = (await response.json()).draft
      assert.equal(updated.payload.trackName, "Новое название")
      assert.equal(updated.audioRelPath, old)
      assert.equal(mkdir.mock.callCount(), 0)
    } finally {
      mkdir.mock.restore()
    }
  })

  await t.test("ошибка INSERT или UPDATE в кабинете и админке не оставляет копий и сохраняет старые WAV", async () => {
    const old = await add("old")
    const single = await makeSingle(old)
    const album = await makeAlbum(old)
    const original = path.join(uploads, "audio", "song.wav")
    await fs.writeFile(original, "original")
    await db.query(`INSERT INTO tracks(id,user_id,track_name,artist_name,genre,cover_path,audio_path,status,created_at,updated_at)
      VALUES ('song',$1,'Song','Artist','Other','',$2,'upload_pending',NOW(),NOW())`, [email, original])
    const before = await files()
    await rejectWrites(async () => {
      assert.equal((await create(request())).status, 500)
      await assert.rejects(patch(request("PATCH"), target(single.id)), /save failed/)
      assert.equal((await adminAudio(request("POST", true), target(single.id))).status, 500)
      assert.equal((await albumAudio(request(), target(album.id))).status, 500)
      assert.equal((await edit(request(), { params: Promise.resolve({ trackId: "song" }) })).status, 500)
    })
    assert.deepEqual(await files(), before)
    assert.equal(await read(old), "old")
    assert.equal(await fs.readFile(original, "utf8"), "original")
    assert.equal((await getUploadDraftById(single.id))?.audioRelPath, old)
  })

  await t.test("замена сохраняет старый WAV, пока на него ссылается сингл или трек альбома", async () => {
    const shared = await add("shared")
    const single = await makeSingle(shared)
    const album = await makeAlbum(shared)
    assert.equal((await patch(request("PATCH"), target(single.id))).status, 200)
    assert.equal(await read(shared), "shared")
    const second = await makeSingle(shared)
    assert.equal((await albumAudio(request(), target(album.id))).status, 200)
    assert.equal(await read(shared), "shared")
    assert.equal((await adminAudio(request("POST", true), target(second.id))).status, 200)
    assert.ok(!(await files()).includes(shared))
  })

  await t.test("отказ DELETE и удаление соседнего черновика сохраняют общий WAV и обложку", async () => {
    const shared = await add("shared")
    const image = randomUUID() + ".png"
    await fs.writeFile(path.join(drafts, image), "cover")
    const single = await createUploadDraft({
      userId: email, kind: "single", status: "collecting", payload: { addons: {} },
      audioRelPath: shared, coverRelPath: image,
    })
    const album = await createUploadDraft({
      userId: email, kind: "album", status: "collecting", coverRelPath: image,
      payload: { addons: {}, albumTracks: [{ tempId: "a", audioRelPath: shared }] },
    })
    await db.exec("CREATE TRIGGER broken BEFORE DELETE ON upload_drafts FOR EACH ROW EXECUTE FUNCTION fail_draft()")
    try {
      await assert.rejects(deleteUploadDraft(single.id), /save failed/)
      assert.equal(await read(shared), "shared")
      assert.equal(await read(image), "cover")
    } finally {
      await db.exec("DROP TRIGGER broken ON upload_drafts")
    }
    assert.ok(await deleteUploadDraft(single.id))
    assert.equal(await read(shared), "shared")
    assert.equal(await read(image), "cover")
    assert.ok(await deleteUploadDraft(album.id))
    assert.ok(!(await files()).includes(shared))
    assert.ok(!(await files()).includes(image))
  })

  await t.test("просроченный черновик не удаляет WAV действующего альбома", async () => {
    const shared = await add("shared")
    const album = await makeAlbum(shared)
    const expired = await createUploadDraft({
      userId: email, kind: "single", status: "collecting", payload: { addons: {} },
      audioRelPath: shared, expiresInDays: -1,
    })
    assert.deepEqual((await expireOverdueUploadDrafts()).map(d => d.id), [expired.id])
    assert.equal(await read(shared), "shared")
    assert.ok(await deleteUploadDraft(album.id))
    assert.ok(!(await files()).includes(shared))
  })

  await t.test("две загрузки из одного снимка альбома сохраняют оба новых WAV", async () => {
    const first = await add("old A")
    const second = await add("old B")
    const album = await createUploadDraft({
      userId: email, kind: "album", status: "collecting",
      payload: { addons: {}, albumTracks: [{ tempId: "a", audioRelPath: first }, { tempId: "b", audioRelPath: second }] },
    })
    const next = await add("new B")
    await fs.writeFile(path.join(drafts, next + ".owner"), email)
    const slow = new NextRequest("https://example.invalid/", {
      method: "POST", headers: { cookie: CABINET_SESSION_COOKIE + "=" + token, "content-type": "application/json" },
    })
    // Запрос B уже прочитал альбом, но пока читает тело запроса, A успевает сохраниться.
    let updatedA = ""
    t.mock.method(slow, "json", async () => {
      const fast = await albumAudio(request(), target(album.id))
      assert.equal(fast.status, 200)
      updatedA = (await fast.json()).audioRelPath
      return { tempId: "b", audioRelPath: next }
    })
    assert.equal((await albumAudio(slow, target(album.id))).status, 200)
    const saved = await getUploadDraftById(album.id)
    assert.deepEqual(saved?.payload.albumTracks, [{ tempId: "a", audioRelPath: updatedA }, { tempId: "b", audioRelPath: next }])
    assert.ok((await files()).includes(updatedA))
    assert.equal(await read(next), "new B")
    assert.ok(!(await files()).includes(first))
    assert.ok(!(await files()).includes(second))
  })

  await t.test("завершение альбома во время загрузки блокирует замену и сохраняет WAV для повтора", async () => {
    const album = await makeAlbum(await add("old"))
    const next = await add("new")
    await fs.writeFile(path.join(drafts, next + ".owner"), email)
    const slow = new NextRequest("https://example.invalid/", {
      method: "POST", headers: { cookie: CABINET_SESSION_COOKIE + "=" + token, "content-type": "application/json" },
    })
    t.mock.method(slow, "json", async () => {
      await markUploadDraftFinalized(album.id)
      return { tempId: "a", audioRelPath: next }
    })
    assert.equal((await albumAudio(slow, target(album.id))).status, 409)
    const current = await getUploadDraftById(album.id)
    assert.equal(current?.status, "finalized")
    assert.deepEqual(current?.payload, album.payload)
    assert.equal(await read(next + ".owner"), email)
    assert.equal(await read(next), "new")
  })

  await t.test("собранный WAV и .owner доступны для повтора только до успешного сохранения", async () => {
    const name = await add("chunk")
    const marker = path.join(drafts, name + ".owner")
    await fs.writeFile(marker, email)
    await rejectWrites(async () => {
      assert.equal((await create(request("POST", false, name))).status, 500)
    })
    assert.equal(await read(name), "chunk")
    assert.equal(await read(name + ".owner"), email)
    assert.equal((await create(request("POST", false, name))).status, 201)
    assert.ok(!(await files()).includes(name + ".owner"))
    assert.equal((await create(request("POST", false, name))).status, 409)
  })

  await t.test("при потере ответа COMMIT и ошибке проверки файл остаётся", async () => {
    const single = await makeSingle(await add("old"))
    fail = "commit"
    await assert.rejects(patch(request("PATCH"), target(single.id)), /commit reply missing/)
    fail = ""
    const saved = await getUploadDraftById(single.id)
    assert.ok(saved?.audioRelPath && saved.audioRelPath !== single.audioRelPath)
    assert.ok((await files()).includes(saved.audioRelPath))
    const before = await files()
    fail = "check"
    await rejectWrites(async () => {
      assert.equal((await create(request())).status, 500)
    })
    fail = ""
    assert.equal((await files()).length, before.length + 1)
  })
})
