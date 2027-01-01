import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises"
import path from "node:path"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { GET as adminCheck } from "../app/api/admin/tracks/[id]/audio-readiness/route"
import { PATCH as editTrack } from "../app/api/admin/tracks/[id]/route"
import { PATCH as editAlbum } from "../app/api/admin/albums/[albumId]/tracks-bulk/route"
import { GET as detail } from "../app/api/cabinet/releases/[id]/route"
import { PATCH as edit } from "../app/api/cabinet/smartlink/[id]/route"
import { GET as ownerPreview } from "../app/api/cabinet/smartlink/[id]/audio/route"
import { POST as create } from "../app/api/cabinet/tools/smartlinks/route"
import { POST as upload, GET as toolsPreview } from "../app/api/cabinet/tools/smartlinks/[id]/audio/route"
import { GET as publicPreview } from "../app/api/smartlink/[slug]/audio/route"
import { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } from "./cabinet-auth"
import { activateSmartlinkPaid, getSmartlinkById, updateSmartlink } from "./cabinet-smartlinks"
import { closePool, execute, getPool } from "./database"
import { applyMigrations } from "./db"
import { ADMIN_SESSION_COOKIE, createSession, destroySession } from "./auth"
import { checkSmartlinkPreviews } from "./smartlink-preview-maintenance"
import { ensureSmartlinkPreviewAudio, findSmartlinkPreview, PreviewError } from "./smartlink-preview-audio"

const missing = ["ffmpeg", "ffprobe"].some(tool => spawnSync(tool, ["-version"], { windowsHide: true }).status !== 0)
function silence(file: string, duration: number) {
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
    "-t", String(duration), "-metadata", "title=private", file], { windowsHide: true })
}
function probe(file: string) {
  const result = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_format", "-show_streams",
    "-of", "json", file], { encoding: "utf8", windowsHide: true }))
  assert.equal(result.streams.length, 1)
  assert.equal(result.streams[0].codec_name, "mp3")
  assert.equal(result.format.tags?.title, undefined)
  return Number(result.format.duration)
}

test("MP3 смартлинков независимы от оригинала релиза", { skip: missing && "Требуются FFmpeg и FFprobe" }, async t => {
  const root = await mkdtemp(path.join(process.cwd(), "_tmp_smartlink_audio_"))
  const saved = process.env
  process.env = { NODE_ENV: "test", PATH: saved.PATH, SystemRoot: saved.SystemRoot,
    UPLOADS_STORAGE_ROOT: root, DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create({ extensions: { citext } })
  const email = "artist@example.invalid"
  const session = createCabinetSession(email)
  t.after(async () => {
    destroyCabinetSession(session)
    await closePool()
    await db.close()
    process.env = saved
    await rm(root, { recursive: true, force: true })
  })
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })
  await applyMigrations()
  const original = path.join(root, "audio", "song.wav")
  await mkdir(path.dirname(original))
  silence(original, 50)
  await execute("INSERT INTO cabinet_users(id,email,password_hash,created_at) VALUES ('owner',?,'-',NOW())", [email])
  await execute(`INSERT INTO tracks(id,user_id,track_name,artist_name,genre,cover_path,audio_path,status,
    smartlink_slug,created_at,updated_at) VALUES ('t',?,'Song','Artist','rock','cover.jpg',?,'released','New_Track',NOW(),NOW())`,
    [email, original])
  const url = "https://example.invalid"
  const target = (id: string) => ({ params: Promise.resolve({ id }) })
  const auth = { cookie: CABINET_SESSION_COOKIE + "=" + session }
  const listen = (slug: string, range = "") => publicPreview(new NextRequest(url, { headers: { range } }),
    { params: Promise.resolve({ slug }) })
  const save = (startSec: number, enabled = true) => edit(new NextRequest(url, {
    method: "PATCH", headers: auth, body: JSON.stringify({ theme: {
      previewAudioEnabled: enabled, previewAudioStartSec: startSec,
    } }),
  }), target("t"))
  const input = { trackId: "tr-t", startSec: 5 }
  assert.equal((await listen("New_Track")).status, 404)
  const admin = createSession()
  t.after(() => destroySession(admin))
  const check = async () => {
    const request = new NextRequest(url, { headers: { cookie: ADMIN_SESSION_COOKIE + "=" + admin } })
    const res = await adminCheck(request, target("t"))
    assert.equal(res.status, 200)
    return res.json()
  }
  assert.equal((await adminCheck(new NextRequest(url, { headers: auth }), target("t"))).status, 401)
  assert.equal((await check()).elapsed, false)
  await db.exec("UPDATE release_status_events SET changed_at=NOW() - INTERVAL '8 days' WHERE track_id='t'")
  const unprepared = await check()
  assert.equal(unprepared.ready, false)
  assert.equal(unprepared.missing, 1)
  assert.deepEqual(await readdir(root), ["audio"], "Проверка ничего не создаёт")
  await t.test("Замена трека обновляет MP3 по тому же адресу, архивирование сохраняет его", async () => {
    const source = path.join(root, "audio", "replace.wav")
    const key = { trackId: "tr-replaced", startSec: 0, sourceWavPath: original }
    const first = await ensureSmartlinkPreviewAudio(key)
    assert.ok(probe(first) > 39)
    silence(source, 8)
    const next = { ...key, sourceWavPath: source }
    assert.equal(await findSmartlinkPreview(next), null)
    const updated = await ensureSmartlinkPreviewAudio(next)
    assert.equal(updated, first)
    assert.ok(probe(updated) > 6 && probe(updated) < 8)
    await unlink(source)
    silence(source, 15)
    assert.equal(await findSmartlinkPreview(next), null)
    const last = await ensureSmartlinkPreviewAudio(next)
    assert.ok(probe(last) > 11 && probe(last) < 13)
    assert.equal(await findSmartlinkPreview(next), last)
    await unlink(source)
    assert.equal(await findSmartlinkPreview(next), last)
  })

  await t.test("Сохранение площадок администратором готовит MP3 у трека и альбома без включения звука", async () => {
    const headers = { cookie: ADMIN_SESSION_COOKIE + "=" + admin }
    const request = () => new NextRequest(url, {
      method: "PATCH", headers, body: JSON.stringify({ platformLinks: { spotify: url } }),
    })
    await execute(`INSERT INTO albums(id,user_id,title,artist_name,cover_path,created_at,updated_at)
      VALUES ('album',?,'Album','Artist','cover.jpg',NOW(),NOW())`, [email])
    for (const id of ["single", "part1", "part2"]) {
      await execute(`INSERT INTO tracks(id,user_id,album_id,track_name,artist_name,genre,cover_path,audio_path,status,created_at,updated_at)
        VALUES (?,?,?,'Track','Artist','rock','cover.jpg',?,'released',NOW(),NOW())`,
        [id, email, id === "single" ? null : "album", original])
    }
    const one = await editTrack(request(), target("single"))
    assert.equal(one.status, 200)
    const album = await editAlbum(request(), { params: Promise.resolve({ albumId: "album" }) })
    assert.equal(album.status, 200)
    const tracks = [(await one.json()).track, ...(await album.json()).tracks]
    assert.equal(tracks.length, 3)
    assert.equal(tracks.filter(track => track.smartlinkSlug).length, 2, "Один адрес сингла и один у всего альбома")
    for (const track of tracks.filter(track => track.smartlinkSlug)) {
      assert.ok(await findSmartlinkPreview({ trackId: "tr-" + track.id, startSec: 0 }))
      assert.equal((await listen(track.smartlinkSlug)).status, 404)
    }
    await db.exec("DELETE FROM tracks WHERE id IN ('single','part1','part2')")
  })
  const response = await save(5)
  assert.equal(response.status, 200, await response.text())
  const file = await findSmartlinkPreview(input)
  assert.ok(file, "MP3 готов до первого публичного обращения")
  assert.equal(path.dirname(file), path.join(root, "smartlink-previews"))
  const duration = probe(file)
  assert.ok(duration > 39 && duration <= 40, String(duration))
  const imported = await create(new NextRequest(url, { headers: auth, method: "POST",
    body: JSON.stringify({ fromReleaseId: "t" }) }))
  assert.equal(imported.status, 200)
  assert.equal((await imported.json()).editorPath, "/cabinet/distribution/music/t/smartlink")
  const slug = "Imported"
  await execute(`INSERT INTO smartlinks(id,user_id,slug,title,track_id,mode,cover_path,preview_audio_path,theme_json,status)
    VALUES ('linked','owner',?,'Song','t','promo','cover.jpg',?,?,'active')`,
    [slug, file, JSON.stringify({ previewAudioEnabled: true, previewAudioStartSec: 5 })])
  assert.equal((await check()).ready, true)
  await t.test("Повреждённый MP3 блокирует подтверждение, проверка оставляет файлы как есть", async () => {
    const savedClip = await readFile(file)
    const invalid = Buffer.alloc(savedClip.length)
    await writeFile(file, invalid)
    assert.equal((await check()).ready, false)
    assert.deepEqual(await readFile(file), invalid)
    await writeFile(file, savedClip)
  })
  await execute(`INSERT INTO tracks(id,user_id,track_name,artist_name,genre,cover_path,audio_path,status,
    created_at,updated_at) VALUES ('other',?,'Copy','Artist','rock','cover.jpg',?,'draft',NOW(),NOW())`, [email, original])
  assert.equal((await check()).shared, true)
  assert.equal((await check()).ready, false)
  await db.exec("DELETE FROM tracks WHERE id='other'")
  await execute(`INSERT INTO smartlinks(id,user_id,slug,title,track_id,cover_path,preview_audio_path,theme_json,status)
    VALUES ('legacy','owner','Old_Link','Old','t','cover.jpg',?,?,'active')`,
    [original, JSON.stringify({ previewAudioEnabled: true, previewAudioStartSec: 3 })])
  assert.equal((await check()).ready, false)
  assert.equal((await checkSmartlinkPreviews(true, "t")).prepared, 1)
  assert.notEqual((await getSmartlinkById("legacy"))?.previewAudioPath, original)
  assert.equal((await checkSmartlinkPreviews(true, "t")).prepared, 0)
  assert.equal((await check()).ready, true)
  await unlink(original)
  assert.equal((await check()).state, "archived")
  const release = await detail(new NextRequest(url + "?detail=1", { headers: auth }), target("t"))
  assert.equal((await release.json()).audio.t.state, "archived")
  const oldAudio = await listen("Old_Link")
  assert.equal(oldAudio.status, 200)
  assert.ok((await oldAudio.arrayBuffer()).byteLength > 0)
  await execute("UPDATE tracks SET audio_path='' WHERE id='t'")
  const bytes = await readFile(file)
  for (const key of ["New_Track", slug]) {
    const full = await listen(key)
    assert.equal(full.headers.get("content-type"), "audio/mpeg")
    assert.deepEqual(Buffer.from(await full.arrayBuffer()), bytes)
    const range = await listen(key, "bytes=40-49")
    assert.equal(range.status, 206)
    assert.deepEqual(Buffer.from(await range.arrayBuffer()), bytes.subarray(40, 50))
    assert.equal((await listen(key, "bytes=9999999-")).status, 416)
  }
  assert.equal((await ownerPreview(new NextRequest(url), target("t"))).status, 401)
  const ownerAudio = await ownerPreview(new NextRequest(url, { headers: auth }), target("t"))
  assert.deepEqual(Buffer.from(await ownerAudio.arrayBuffer()), bytes)
  assert.equal((await save(10)).status, 400)
  assert.deepEqual(Buffer.from(await (await listen("New_Track")).arrayBuffer()), bytes)
  assert.equal((await save(5, false)).status, 200)
  assert.equal((await listen("New_Track")).status, 404)
  assert.equal((await save(5)).status, 200)

  await t.test("У ручной загрузки сохраняется только выбранный MP3, повторной нарезки нет", async () => {
    const draft = await create(new NextRequest(url, { headers: auth, method: "POST", body: "{}" }))
    assert.equal(draft.status, 201)
    const { id, slug } = await draft.json()
    await updateSmartlink(id, { coverPath: "external.jpg", theme: (await getSmartlinkById("linked"))!.theme })
    assert.equal((await listen(slug)).status, 404)
    assert.equal(await activateSmartlinkPaid(id, "owner"), true)
    const local = path.join(root, "sample.mp3")
    silence(local, 12)
    const form = new FormData()
    form.set("file", new File([new Uint8Array(await readFile(local))], "sample.mp3", { type: "audio/mpeg" }))
    const send = async (sec: number) => {
      form.set("startSec", String(sec))
      return upload(new NextRequest(url, { method: "POST", headers: auth, body: form }), target(id))
    }
    const result = await send(7)
    assert.equal(result.status, 200, await result.text())
    const stored = (await getSmartlinkById(id))!.previewAudioPath!
    assert.deepEqual(await readdir(path.dirname(stored)), [path.basename(stored)])
    const length = probe(stored)
    assert.ok(length > 4.8 && length < 5.2, String(length))
    assert.equal((await send(60)).status, 400)
    assert.equal((await getSmartlinkById(id))!.previewAudioPath, stored)
    const request = new NextRequest(url, { headers: auth })
    for (const res of [await listen(slug), await toolsPreview(request, target(id))]) {
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), await readFile(stored))
    }
    assert.equal((await send(0)).status, 200)
    const short = (await getSmartlinkById(id))!.previewAudioPath!
    assert.ok(probe(short) < 11)
    assert.deepEqual(await readdir(path.dirname(short)), [path.basename(short)])
    assert.deepEqual(await readFile(file), bytes)
  })

  await t.test("Старый WAV-кэш восстанавливается после неудачи без оригинала", async () => {
    const legacy = { trackId: "tr-legacy", startSec: 120 }
    await assert.rejects(ensureSmartlinkPreviewAudio(legacy), PreviewError)
    silence(path.join(root, "smartlink-previews", "tr-legacy-s120-d25.wav"), 25)
    const [a, b] = await Promise.all([ensureSmartlinkPreviewAudio(legacy), ensureSmartlinkPreviewAudio(legacy)])
    assert.equal(a, b)
    const restoredDuration = probe(a)
    assert.ok(restoredDuration > 24 && restoredDuration <= 25)
    await assert.rejects(ensureSmartlinkPreviewAudio({ ...legacy, trackId: "tr-../audio" }))
  })
})
