import assert from "node:assert/strict"
import { promises as fs } from "node:fs"
import path from "node:path"
import test, { type TestContext } from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { POST } from "../app/api/cabinet/releases/[id]/tracks/route"
import { POST as reorder } from "../app/api/cabinet/releases/[id]/tracks/reorder/route"
import { POST as submitRelease } from "../app/api/cabinet/releases/[id]/submit/route"
import { POST as createRelease } from "../app/api/cabinet/releases/route"
import { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } from "./cabinet-auth"
import { closePool, getPool } from "./database"
import { applyMigrations } from "./db"
import { getCabinetUserByEmail } from "./cabinet-users"
import { createReleaseFromAiTracksResult } from "./ai-tracks-to-release"
import { createUploadDraft, deleteUploadDraft, getUploadDraftById, getUploadDraftsDir } from "./upload-drafts"
import { finalizeUploadDraftCore } from "./upload-draft-finalize"
import { withNewTrackFiles } from "./new-track-files"
import { currentOffer } from "./legal-acceptance"
import { getReleaseById } from "./releases"
import { GENRES, TRACK_MOODS } from "./track-constants"
import sharp from "sharp"
import { getAudioDir, getCoversDir, getUploadsBasePath } from "./tracks"

test("Откат WAV в мастере релизов после ошибки записи трека", async t => {
  const env = process.env
  const root = process.cwd()
  const dir = await fs.mkdtemp(path.join(root, "_tmp_test_release_wav_"))
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated", TMPDIR: dir, TMP: dir, TEMP: dir }
  const db = await PGlite.create({ extensions: { citext } })
  const token = createCabinetSession("artist@example.invalid")
  t.after(async () => {
    process.env = env
    destroyCabinetSession(token)
    await closePool()
    await db.close()
    assert.equal(path.dirname(dir), root)
    assert.ok(path.basename(dir).startsWith("_tmp_test_release_wav_"))
    await fs.rm(dir, { recursive: true, force: true })
  })

  const wav = Buffer.concat([
    Buffer.from("5249464634b1020057415645666d7420100000000100020044ac000010b10200040010006461746110b10200", "hex"),
    Buffer.alloc(44100 * 4),
  ])
  type Scenario = "normal" | "committed" | "pending" | "smartlink" | "lookup-offline"
  let scenario: Scenario = "normal"
  let copied = ""
  let lockProbed = false
  let checked = false
  const run = async (sql: string, values: unknown[] = []) => {
    if (/^\s*INSERT INTO tracks\b/i.test(sql)) {
      const file = values.find(value => typeof value === "string" && value.endsWith(".wav"))
      if (typeof file === "string" && (await fs.readFile(file)).equals(wav)) copied = file
    }
    if (copied && /pg_try_advisory_xact_lock/i.test(sql) && values.includes(copied)) {
      lockProbed = true
      // Имитируем ещё занятую блокировку. У PGlite только одно подключение.
      if (scenario === "pending") return { rows: [{ finished: false }], rowCount: 1 }
    }
    if (copied && /\bSELECT\b/i.test(sql) && /\baudio_path\b/i.test(sql) && values.flat().includes(copied)) {
      checked = true
      if (scenario === "lookup-offline") throw new Error("Проверка привязок недоступна")
    }
    if (copied && scenario === "pending" && sql.trim() === "COMMIT") {
      throw new Error("Обрыв связи во время COMMIT")
    }
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    if (copied && scenario === "smartlink" && sql.trim() === "ROLLBACK") {
      await db.query(`INSERT INTO smartlinks(id,user_id,slug,preview_audio_path)
        VALUES ('preview','artist@example.invalid','preview',$1)`, [copied])
    }
    // Данные уже зафиксированы в PGlite, но приложение не получило подтверждение.
    if (copied && scenario === "committed" && sql.trim() === "COMMIT") {
      throw new Error("Потерян ответ COMMIT")
    }
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть запрещена в тесте") })
  await applyMigrations()

  const cwd = t.mock.method(process, "cwd", () => dir)
  const access = t.mock.method(fs, "access", async () => { throw Object.assign(new Error("Нет общего хранилища"), { code: "ENOENT" }) })
  const uploads = await getUploadsBasePath()
  access.mock.restore()
  cwd.mock.restore()
  assert.equal(uploads, path.join(dir, "data", "uploads"))
  const audio = await getAudioDir()
  const previous = path.join(audio, "previous.wav")
  const cover = path.join(await getCoversDir(), "shared.jpg")
  await fs.writeFile(previous, "Прежний WAV")
  await fs.writeFile(cover, "Общая обложка")
  await db.exec(`INSERT INTO cabinet_users(id,email,password_hash,created_at,subscription_name,purchased_tracks_balance,
      first_name,last_name,registration_address,phone,kyc_status)
    VALUES ('artist','artist@example.invalid','-','2026-06-01','Fix',2,'Иван','Тест','Адрес','12345','verified')`)
  await db.query(`INSERT INTO releases(id,user_id,kind,title,artist_name,cover_path,created_at,updated_at)
    VALUES ('album','artist@example.invalid','album','Альбом','Артист',$1,NOW(),NOW())`, [cover])
  await db.query(`INSERT INTO tracks(id,user_id,release_id,track_name,artist_name,genre,status,cover_path,audio_path,created_at,updated_at)
    VALUES ('previous','artist@example.invalid','album','Первый','Артист','Pop','draft',$1,$2,NOW(),NOW())`, [cover, previous])
  await db.exec("ALTER TABLE tracks ADD CONSTRAINT test_reject_track CHECK (track_name <> 'Отказ')")

  const headers = { cookie: CABINET_SESSION_COOKIE + "=" + token }
  const postWav = (id: string, name: string) => {
    const body = new FormData()
    body.set("trackName", name)
    body.set("audio", new Blob([new Uint8Array(wav)]), "Новый трек.wav")
    const request = new NextRequest(`https://example.invalid/api/cabinet/releases/${id}/tracks`, {
      method: "POST", headers, body,
    })
    return POST(request, { params: Promise.resolve({ id }) })
  }
  const upload = async (name: string, status: number, stored: boolean, mode: Scenario = "normal") => {
    scenario = mode
    copied = ""
    lockProbed = false
    checked = false
    const response = await postWav("album", name)
    assert.equal(response.status, status)
    assert.equal(path.dirname(copied), audio, "До INSERT в хранилище должен появиться полный WAV")
    const rows = await db.query("SELECT track_name FROM tracks WHERE audio_path = $1", [copied])
    assert.deepEqual(rows.rows, stored ? [{ track_name: name }] : [])
    assert.equal(await fs.readFile(previous, "utf8"), "Прежний WAV")
    assert.equal(await fs.readFile(cover, "utf8"), "Общая обложка")
    assert.deepEqual(await fs.readdir(path.join(dir, "parallax-multipart")), [])
  }

  await t.test("отказ INSERT удаляет только новую копию после проверки привязок", async () => {
    await upload("Отказ", 500, false)
    assert.deepEqual(await fs.readdir(audio), ["previous.wav"])
    assert.equal(checked, true)
  })
  await t.test("успешная запись сохраняет WAV", async () => {
    await upload("Успех", 201, true)
    assert.deepEqual(await fs.readFile(copied), wav)
  })
  await t.test("потеря ответа после COMMIT сохраняет файл привязанного трека", async () => {
    await upload("Ответ потерян", 500, true, "committed")
    assert.equal(lockProbed, true)
    assert.equal(checked, true)
    assert.deepEqual(await fs.readFile(copied), wav)
  })
  await t.test("пока результат COMMIT неизвестен, отсутствие видимой строки не позволяет удалить WAV", async () => {
    await upload("Запись продолжается", 500, false, "pending")
    assert.equal(lockProbed, true)
    assert.equal(checked, false)
    assert.deepEqual(await fs.readFile(copied), wav)
  })
  await t.test("привязка WAV к превью смартлинка защищает файл даже без записи трека", async () => {
    await upload("Отказ", 500, false, "smartlink")
    const preview = await db.query("SELECT preview_audio_path FROM smartlinks WHERE id = 'preview'")
    assert.deepEqual(preview.rows, [{ preview_audio_path: copied }])
    assert.equal(checked, true)
    assert.deepEqual(await fs.readFile(copied), wav)
  })
  await t.test("при недоступной проверке привязок файл остаётся на месте", async () => {
    await upload("Отказ", 500, false, "lookup-offline")
    assert.equal(checked, true)
    assert.deepEqual(await fs.readFile(copied), wav)
  })

  scenario = "normal"
  // В одной сессии PGlite даём второму запросу завершиться после копирования, до BEGIN первого.
  function afterCopy(sub: TestContext, action: () => Promise<void>) {
    const copy = fs.copyFile
    const hook = sub.mock.method(fs, "copyFile", async (...args: Parameters<typeof copy>) => {
      await copy(...args)
      hook.mock.restore()
      await action()
    })
  }

  await t.test("параллельные загрузки учитывают пропуски в порядке и свежие данные альбома", async sub => {
    await db.exec("UPDATE tracks SET track_order = 7 WHERE id = 'previous'")
    afterCopy(sub, async () => {
      await db.exec("UPDATE releases SET artist_name = 'Новое имя' WHERE id = 'album'")
      assert.equal((await postWav("album", "Сначала")).status, 201)
    })
    const response = await postWav("album", "Потом")
    assert.equal(response.status, 201)
    const { track, tracks } = await response.json()
    assert.equal(track.artistName, "Новое имя")
    assert.equal(track.trackOrder, 9)
    assert.equal(tracks.at(-2).trackOrder, 8)
    assert.equal(tracks.at(-2).trackName, "Сначала")
  })

  await t.test("перестановка принимает только актуальный состав и повторно проверяет статус", async sub => {
    const snapshot = () => db.query<{ id: string }>("SELECT id FROM tracks WHERE release_id = 'album' ORDER BY track_order")
    const ids = (await snapshot()).rows.map(item => item.id).reverse()
    const sort = (trackIds: string[]) => reorder(new NextRequest("https://example.invalid", {
      method: "POST", headers, body: JSON.stringify({ trackIds }),
    }), { params: Promise.resolve({ id: "album" }) })
    assert.equal((await sort(ids.slice(1))).status, 409)
    assert.equal((await sort([ids[1], ...ids.slice(1)])).status, 409)
    assert.equal((await sort(["foreign", ...ids.slice(1)])).status, 409)
    const sorted = await sort(ids)
    assert.equal(sorted.status, 200)
    assert.deepEqual((await sorted.json()).tracks.map((item: { id: string }) => item.id), ids)
    const request = new NextRequest("https://example.invalid", { method: "POST", headers })
    sub.mock.method(request, "json", async () => {
      await db.exec("UPDATE releases SET status = 'on_moderation' WHERE id = 'album'")
      return { trackIds: [...ids].reverse() }
    })
    const late = await reorder(request, { params: Promise.resolve({ id: "album" }) })
    assert.equal(late.status, 409)
    assert.deepEqual((await snapshot()).rows.map(item => item.id), ids)
    await db.exec("UPDATE releases SET status = 'draft' WHERE id = 'album'")
  })

  await t.test("одновременные загрузки в сингл сохраняют только первый записанный трек", async sub => {
    await db.exec(`INSERT INTO releases(id,user_id,kind,title,created_at,updated_at)
      VALUES ('single','artist@example.invalid','single','Сингл',NOW(),NOW())`)
    const before = await fs.readdir(audio)
    afterCopy(sub, async () => {
      assert.equal((await postWav("single", "Первый")).status, 201)
    })
    assert.equal((await postWav("single", "Второй")).status, 409)
    const rows = await db.query<{ audio_path: string; track_name: string }>(
      "SELECT audio_path, track_name FROM tracks WHERE release_id = 'single'")
    assert.deepEqual(rows.rows.map(row => row.track_name), ["Первый"])
    assert.deepEqual((await fs.readdir(audio)).filter(file => !before.includes(file)), [path.basename(rows.rows[0].audio_path)])
    assert.deepEqual(await fs.readFile(rows.rows[0].audio_path), wav)
    assert.deepEqual(await fs.readdir(path.join(dir, "parallax-multipart")), [])
  })

  await t.test("смена владельца во время загрузки отменяет добавление и удаляет новую копию", async sub => {
    const before = await fs.readdir(audio)
    afterCopy(sub, async () => {
      await db.exec("UPDATE releases SET user_id = 'other@example.invalid' WHERE id = 'album'")
    })
    assert.equal((await postWav("album", "Лишний")).status, 409)
    assert.deepEqual(await fs.readdir(audio), before)
    assert.equal(await fs.readFile(cover, "utf8"), "Общая обложка")
  })

  await t.test("при конфликте имён удаляется только уже созданная часть партии", async () => {
    const destination = path.join(audio, "first-copy.wav")
    await assert.rejects(withNewTrackFiles("album", [
      { source: previous, destination },
      { source: previous, destination: cover },
    ], async () => { throw new Error("Запись в БД не должна начинаться") }), { code: "EEXIST" })
    await assert.rejects(fs.stat(destination), { code: "ENOENT" })
    assert.equal(await fs.readFile(previous, "utf8"), "Прежний WAV")
    assert.equal(await fs.readFile(cover, "utf8"), "Общая обложка")
  })

  const email = "author@example.invalid"
  await db.query(`INSERT INTO cabinet_users(id,email,password_hash,created_at,subscription_name,purchased_tracks_balance)
    VALUES ('author',$1,'-','2026-06-01','Fix',2)`, [email])
  await t.test("при отказе сохранения трека из студии исходник остаётся доступен", async () => {
    const cabinetUser = await getCabinetUserByEmail(email)
    assert.ok(cabinetUser)
    const studio = path.join(uploads, "ai-tracks")
    await fs.mkdir(studio)
    const source = path.join(studio, "result.wav")
    await fs.writeFile(source, wav)
    await db.exec(`
      INSERT INTO ai_tracks_jobs(id,user_id,idempotency_key,status,mode,settings_json,provider,model_id)
        VALUES ('job','author','key','SUCCESS','simple','{}','test','test');
      INSERT INTO ai_tracks_results(id,job_id,user_id,title,audio_storage_key,audio_format)
        VALUES ('result','job','author','Отказ','ai-tracks/result.wav','wav')`)
    const before = await fs.readdir(audio)
    copied = ""
    await assert.rejects(createReleaseFromAiTracksResult({ cabinetUser, resultId: "result" }), { code: "23514" })
    assert.equal(path.dirname(copied), audio)
    assert.deepEqual(await fs.readdir(audio), before)
    assert.deepEqual(await fs.readFile(source), wav)
  })
  await t.test("при сбое удаляются только новые копии, при повторной отправке сохраняются общие файлы", async () => {
    const drafts = await getUploadDraftsDir()
    const source = path.join(drafts, "origin.wav")
    const image = path.join(drafts, "origin.png")
    await fs.writeFile(source, wav)
    await sharp({ create: { width: 3000, height: 3000, channels: 3, background: "#ddd" } }).png().toFile(image)
    const date = new Date(Date.now() + 60 * 86400000)
    while (date.getUTCDay() === 0 || date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() + 1)
    const draft = await createUploadDraft({
      userId: email, kind: "single", status: "collecting", audioRelPath: "origin.wav", coverRelPath: "origin.png",
      payload: { trackName: "Отказ", artistName: "Автор", releaseDate: date.toISOString().slice(0, 10),
        genre: "Pop", isInstrumental: true, addons: {} },
    })
    const before = await fs.readdir(audio)
    copied = ""
    await assert.rejects(finalizeUploadDraftCore(draft), { code: "23514" })
    assert.equal(path.dirname(copied), audio)
    assert.deepEqual(await fs.readdir(audio), before)
    assert.deepEqual(await fs.readdir(path.dirname(cover)), ["shared.jpg"])
    assert.deepEqual(await fs.readFile(source), wav)
    assert.ok((await fs.stat(image)).size > 0)
    assert.equal((await getUploadDraftById(draft.id))?.status, "collecting")

    const another = await createUploadDraft({
      userId: email, kind: "album", status: "collecting", coverRelPath: draft.coverRelPath,
      payload: { addons: {}, albumTracks: [{ tempId: "a", audioRelPath: draft.audioRelPath }] },
    })
    await db.exec("ALTER TABLE tracks DROP CONSTRAINT test_reject_track")
    const submitted = await finalizeUploadDraftCore(draft)
    assert.ok(submitted.ok && submitted.track)
    assert.equal(submitted.draft.status, "finalized")
    assert.deepEqual(await fs.readFile(source), wav)
    assert.ok((await fs.stat(image)).size > 0)
    assert.ok(await deleteUploadDraft(another.id))
    await assert.rejects(fs.stat(source), { code: "ENOENT" })
    await assert.rejects(fs.stat(image), { code: "ENOENT" })
    assert.deepEqual(await fs.readFile(submitted.track.audioPath), wav)
    assert.ok((await fs.stat(submitted.track.coverPath)).size > 0)
  })

  await t.test("создание релиза очищает новую обложку при отказе БД и сохраняет при успехе", async () => {
    await db.exec("ALTER TABLE releases ADD CONSTRAINT test_reject_release CHECK (title <> 'Отказ обложки')")
    const png = await sharp({ create: { width: 3000, height: 3000, channels: 3, background: "#111" } }).png().toBuffer()
    const submit = (title: string, ai = false) => {
      const body = new FormData()
      body.set("title", title)
      if (ai) body.set("requestAiCover", "true")
      else body.set("cover", new Blob([new Uint8Array(png)], { type: "image/png" }), "cover.png")
      return createRelease(new NextRequest("https://example.invalid/api/cabinet/releases", {
        method: "POST", headers: { cookie: CABINET_SESSION_COOKIE + "=" + token }, body,
      }))
    }

    const covers = await getCoversDir()
    const before = await fs.readdir(covers)
    assert.equal((await submit("Отказ обложки")).status, 500)
    assert.deepEqual(await fs.readdir(covers), before)
    assert.deepEqual(await fs.readdir(path.join(dir, "parallax-multipart")), [])
    const response = await submit("Новый релиз")
    assert.equal(response.status, 201)
    const { release } = await response.json()
    const result = await db.query("SELECT cover_path FROM releases WHERE id = $1", [release.id])
    assert.deepEqual(result.rows, [{ cover_path: release.coverPath }])
    assert.deepEqual(await fs.readFile(release.coverPath), png)
    assert.deepEqual(await fs.readdir(path.join(dir, "parallax-multipart")), [])
    const ai = await submit("Заказ обложки", true)
    assert.equal(ai.status, 201)
    assert.equal((await ai.json()).release.coverPath, "")
    assert.equal((await fs.readdir(covers)).length, before.length + 1)
  })

  await t.test("отправка на модерацию между загрузкой WAV и INSERT сохраняет оплаченный состав", async sub => {
    const id = "race"
    const date = new Date(Date.now() + 60 * 86400000)
    while (date.getUTCDay() === 0 || date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() + 1)
    const image = path.join(dir, "race.png")
    await sharp({ create: { width: 3000, height: 3000, channels: 3, background: "#ddd" } }).png().toFile(image)
    await db.query(`INSERT INTO releases(id,user_id,kind,title,artist_name,cover_path,release_date,
      cover_created_with_ai,created_at,updated_at)
      VALUES ('race','artist@example.invalid','album','Альбом','Артист',$1,$2,'no',NOW(),NOW())`,
      [image, date.toISOString().slice(0, 10)])
    for (const name of ["Один", "Два"]) assert.equal((await postWav(id, name)).status, 201)
    await db.query(`UPDATE tracks SET genre = $1, mood = $2, short_description = 'Описание', music_author = 'Автор',
      music_rights = 'Музыка написана мной. Есть проект', is_instrumental = TRUE,
      ai_labeling_json = '{"mode":"human"}' WHERE release_id = 'race'`, [GENRES[0], TRACK_MOODS[0]])
    const before = await fs.readdir(audio)
    afterCopy(sub, async () => {
      const request = new NextRequest("https://example.invalid/api/cabinet/releases/race/submit", {
        method: "POST", headers, body: JSON.stringify({
          consentOffer: true, offerHash: currentOffer().hash, expectedAmountRub: 0,
          expectedUpdatedAt: (await getReleaseById(id))!.updatedAt,
        }),
      })
      const response = await submitRelease(request, { params: Promise.resolve({ id }) })
      assert.equal(response.status, 200, (await response.json()).error)
    })
    assert.equal((await postWav(id, "Три")).status, 409)
    assert.equal((await postWav(id, "Четыре")).status, 400)
    const rows = await db.query(`SELECT track_name, status, fix_pack_credits_charged FROM tracks
      WHERE release_id = 'race' ORDER BY track_order`)
    assert.deepEqual(rows.rows, ["Один", "Два"].map(track_name => ({
      track_name, status: "on_moderation", fix_pack_credits_charged: true,
    })))
    const account = await db.query("SELECT purchased_tracks_balance FROM cabinet_users WHERE id = 'artist'")
    assert.deepEqual(account.rows, [{ purchased_tracks_balance: 0 }])
    assert.deepEqual(await fs.readdir(audio), before)
    assert.deepEqual(await fs.readdir(path.join(dir, "parallax-multipart")), [])
    assert.ok((await fs.stat(image)).size > 0)
  })
})
