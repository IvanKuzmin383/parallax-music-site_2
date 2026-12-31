import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import sharp from "sharp"
import { POST as single } from "../app/api/cabinet/tracks/route"
import { POST as album } from "../app/api/cabinet/albums/route"
import { POST as init } from "../app/api/cabinet/albums/init/route"
import { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } from "./cabinet-auth"
import { closePool, getPool, queryOne } from "./database"
import { applyMigrations } from "./db"
import { getEarliestAvailableReleaseDate } from "./release-date-tiers"
import { formatMoscowDateString } from "./moscow-time"
import { parseLocalDateFromYyyyMmDd, toReleaseDateYyyyMmDd } from "./release-date-validation"
import { getUploadsBasePath } from "./tracks"

test("Прямые маршруты проверяют лимит до загрузки и под блокировкой владельца", async t => {
  const saved = process.env
  const root = process.cwd()
  const dir = await fs.mkdtemp(path.join(root, "_tmp_test_direct_limit_"))
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated", TMPDIR: dir, TMP: dir, TEMP: dir }
  const db = await PGlite.create({ extensions: { citext } })
  const token = createCabinetSession("test@example.invalid")
  t.after(async () => {
    process.env = saved
    destroyCabinetSession(token)
    await closePool()
    await db.close()
    assert.equal(path.dirname(dir), root)
    assert.ok(path.basename(dir).startsWith("_tmp_test_direct_limit_"))
    await fs.rm(dir, { recursive: true, force: true })
  })
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  let beforeTransaction: (() => Promise<unknown>) | undefined
  t.mock.method(pool, "connect", async () => {
    const before = beforeTransaction
    beforeTransaction = undefined
    if (before) await before()
    return { query: run, release() {} }
  })
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть запрещена в тесте") })
  await applyMigrations()
  const cwd = t.mock.method(process, "cwd", () => dir)
  const access = t.mock.method(fs, "access", async () => { throw Object.assign(new Error("Нет общего хранилища"), { code: "ENOENT" }) })
  const uploads = await getUploadsBasePath()
  access.mock.restore()
  cwd.mock.restore()
  assert.equal(uploads, path.join(dir, "data", "uploads"))

  await db.exec(`
    INSERT INTO cabinet_users(id, email, password_hash, created_at, first_name, last_name, phone,
      registration_address, kyc_status, subscription_name, subscription_expires_at)
    VALUES ('u','test@example.invalid','-',NOW(),'Иван','Тест','12345','Адрес','verified','Start',NOW()+interval '1 month');
    INSERT INTO cabinet_user_artist_subscriptions(id, user_id, subscription_name, subscription_expires_at, created_at, updated_at)
    VALUES ('slot','u','Start',NOW()+interval '1 month',NOW(),NOW());
  `)

  const cover = await sharp({ create: { width: 3000, height: 3000, channels: 3, background: "#ddd" } }).png().toBuffer()
  const date = new Date(Date.now() + 60 * 86400000)
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() + 1)
  // Одна секунда тишины PCM stereo 16 бит, 44,1 кГц.
  const wav = new Blob([Buffer.from("5249464634b1020057415645666d7420100000000100020044ac000010b10200040010006461746110b10200", "hex"), new Uint8Array(44100 * 4)])
  const send = async (
    route: (request: NextRequest) => Promise<Response>, count: number, status: number,
    releaseDate = date.toISOString().slice(0, 10),
  ) => {
    const body = new FormData()
    body.set("consentOfferLicense", "true")
    body.set("releaseDate", releaseDate)
    body.set("cover", new Blob([new Uint8Array(cover)]), "cover.png")
    const meta = {
      genre: "Pop", mood: "Спокойное", trackName: "Трек", shortDescription: "Тест",
      musicRights: "Музыка написана мной. Есть проект", isInstrumental: true,
    }
    if (route === single) {
      body.set("artistName", "Артист")
      body.set("audio", wav, "audio.wav")
      for (const [key, value] of Object.entries(meta)) body.set(key, String(value))
    } else {
      body.set("albumTitle", "Альбом")
      body.set("albumArtistName", "Артист")
      body.set("tracksMeta", JSON.stringify(Array.from({ length: count }, (_, n) => ({ ...meta, tempId: String(n) }))))
      if (route === album) for (let i = 0; i < count; i++) body.set("audio_" + i, wav, "audio.wav")
    }
    const headers = { cookie: CABINET_SESSION_COOKIE + "=" + token }
    const response = await route(new NextRequest("https://example.invalid/", { method: "POST", headers, body }))
    const data = await response.json()
    assert.equal(response.status, status, data.error)
    if (status === 403) {
      assert.equal(data.code, "TRACK_LIMIT_EXCEEDED")
      assert.equal(data.upgradePlan, "medium")
    }
    return data
  }

  await send(init, 4, 403)
  assert.equal((await queryOne("SELECT artist_name FROM cabinet_user_artist_subscriptions"))?.artist_name, null)
  assert.equal((await send(album, 2, 201)).tracks.length, 2)
  assert.equal((await queryOne("SELECT artist_name FROM cabinet_user_artist_subscriptions"))?.artist_name, "Артист")

  // Другой запрос занял последнее место между предварительной проверкой и записью.
  beforeTransaction = () => db.exec(`
    INSERT INTO tracks(id, user_id, artist_name, track_name, genre, status, cover_path, audio_path, created_at, updated_at)
    VALUES ('other','test@example.invalid','Артист','Другой','Pop','released','','',NOW(),NOW())
  `)
  await send(single, 1, 403)
  assert.equal((await fs.readdir(path.join(uploads, "audio"))).length, 2)
  assert.equal((await fs.readdir(path.join(uploads, "covers"))).length, 1)
  await send(album, 1, 403)
  await db.exec("UPDATE tracks SET status = 'rejected' WHERE id = 'other'")
  await send(single, 1, 201)
  await send(init, 1, 403)
  await db.exec("UPDATE cabinet_user_artist_subscriptions SET subscription_name = 'Medium'")
  assert.equal((await send(init, 3, 201)).trackSlots.length, 3)
  assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM albums"))?.n, 2)

  await t.test("платный срок требует заказа, Fix списывается только при отправке", async () => {
    await db.exec("UPDATE cabinet_users SET subscription_name = 'Fix', purchased_tracks_balance = 3, created_at = '2026-06-01'")
    const balance = async () => (await queryOne("SELECT purchased_tracks_balance AS n FROM cabinet_users"))?.n
    const today = parseLocalDateFromYyyyMmDd(formatMoscowDateString(new Date()))!
    const near = toReleaseDateYyyyMmDd(getEarliestAvailableReleaseDate(today))!
    assert.match((await send(single, 1, 400, near)).error, /оплатите/)
    assert.match((await send(album, 2, 400, near)).error, /оплатите/)
    await send(init, 2, 201, near)
    assert.equal(await balance(), 3)
    await send(single, 1, 201)
    assert.equal(await balance(), 2)
    await send(album, 2, 201)
    assert.equal(await balance(), 0)
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM tracks WHERE fix_pack_credits_charged"))?.n, 3)
    assert.equal((await queryOne("SELECT COUNT(*)::int AS n FROM tracks WHERE fix_pack_credits_charged AND status = 'upload_pending'"))?.n, 0)
  })

  await db.exec(`
    UPDATE cabinet_users SET subscription_name = 'Fix', purchased_tracks_balance = 3, created_at = '2026-06-01';
    CREATE FUNCTION fail_direct_upload() RETURNS trigger AS $$
    BEGIN
      IF NEW.album_id IS NULL OR EXISTS (SELECT 1 FROM tracks WHERE album_id = NEW.album_id) THEN
        RAISE EXCEPTION 'direct upload insert rejected' USING ERRCODE = 'P2011';
      END IF;
      RETURN NEW;
    END; $$ LANGUAGE plpgsql;
    CREATE TRIGGER reject_single_or_second_track BEFORE INSERT ON tracks
      FOR EACH ROW EXECUTE FUNCTION fail_direct_upload();
  `)

  const media = async (folder: string) => {
    const root = path.join(uploads, folder)
    const files = new Map<string, { size: number; hash: string }>()
    for (const name of await fs.readdir(root)) {
      const data = await fs.readFile(path.join(root, name))
      files.set(name, { size: data.length, hash: createHash("sha256").update(data).digest("hex") })
    }
    return files
  }
  const snapshot = async () => ({
    audio: await media("audio"),
    covers: await media("covers"),
    balance: (await queryOne("SELECT purchased_tracks_balance FROM cabinet_users"))?.purchased_tracks_balance,
    tracks: (await db.query("SELECT id,album_id,audio_path,cover_path,fix_pack_credits_charged FROM tracks ORDER BY id")).rows,
    albums: (await db.query("SELECT id,cover_path FROM albums ORDER BY id")).rows,
  })

  for (const [label, route, count] of [
    ["сингл", single, 1],
    ["альбом с отказом на втором треке", album, 2],
    ["пустые WAV при подготовке альбома", init, 2],
  ] as const) {
    await t.test(`Ошибка INSERT - ${label}. Прежние файлы, привязки и баланс Fix сохранены`, async sub => {
      const before = await snapshot()
      const errors = sub.mock.method(console, "error", () => {})
      const prepared: number[] = []
      let newCovers = 0
      beforeTransaction = async () => {
        for (const [name, file] of await media("audio")) {
          if (!before.audio.has(name)) prepared.push(file.size)
        }
        newCovers = (await media("covers")).size - before.covers.size
      }
      await send(route, count, 500)
      assert.ok(errors.mock.calls.some(call => call.arguments.some(arg => arg?.code === "P2011")))
      assert.ok(errors.mock.calls.every(call => !JSON.stringify(call.arguments).includes("direct upload insert rejected")))
      assert.deepEqual(prepared, Array(count).fill(route === init ? 0 : wav.size))
      assert.equal(newCovers, 1)
      assert.deepEqual(await snapshot(), before)
    })
  }
})
