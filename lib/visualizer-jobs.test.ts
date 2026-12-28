import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test, { type TestContext } from "node:test"
import { promisify } from "node:util"
import { NextRequest } from "next/server"
import { GET as latest, POST } from "../app/api/visualizer/jobs/route"
import { DELETE, GET } from "../app/api/visualizer/jobs/[id]/route"
import { GET as download } from "../app/api/visualizer/jobs/[id]/download/route"
import { defaultStyle, type RenderSettings } from "./public-tools/studio/types"
import {
  cancelJob, claimJob, cleanJobs, downloadPath, finishJob, getJob, jobCancelled, jobRoot, reportJob, submitJob,
} from "./visualizer-jobs"

const settings: RenderSettings = {
  mode: "studio:halo", ratio: "1:1", fullHD: false, title: "Тест", artist: "",
  timer: false, color: "#123456", gain: 1, focus: .5, circleFit: "fit", start: 0, length: 1,
  captions: { title: defaultStyle, artist: defaultStyle },
}
const owner = "owner"

async function setup(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), "visualizer-test-"))
  for (const [name, value] of Object.entries({
    VISUALIZER_JOB_ROOT: root, VISUALIZER_MIN_FREE_BYTES: "1", VISUALIZER_QUEUE_LIMIT: "3", VISUALIZER_QUEUE_GID: "",
  })) {
    const saved = process.env[name]
    process.env[name] = value
    t.after(() => {
      if (saved === undefined) delete process.env[name]
      else process.env[name] = saved
    })
  }
  t.after(() => rm(root, { force: true, recursive: true }))
  await writeFile(path.join(root, "heartbeat"), "")
  return root
}

const enqueue = (requestId = randomUUID()) => submitJob(owner, async dir => {
  await writeFile(path.join(dir, "audio.wav"), "input")
  return { requestId, settings, audio: "audio.wav" }
})

test("visualizer refuses to share files outside the private renderer group", async t => {
  const root = await setup(t)
  process.env.VISUALIZER_QUEUE_GID = String((await stat(root)).gid + 1)
  await assert.rejects(enqueue(), { status: 503 })
  assert.deepEqual(await readdir(root), ["heartbeat"])
})

test("visualizer queue serializes admission, claim, cancellation and recovery", async t => {
  const root = await setup(t)
  const key = randomUUID()
  const [a, retry] = await Promise.all([enqueue(key), enqueue(key)])
  assert.equal(a.id, retry.id)
  assert.equal(a.position, 1)
  const claims = (await Promise.all([claimJob(), claimJob(), claimJob()])).filter(Boolean)
  assert.equal(claims.length, 1)
  const job = claims[0]!
  assert.equal(job.id, a.id)
  assert.equal(job.audio, path.join(root, a.id, "audio.wav"))
  assert.deepEqual(job.settings, settings)
  await reportJob(a.id, .6)
  await reportJob(a.id, .15)
  assert.equal((await getJob(owner, a.id))?.progress, .6)
  const b = await enqueue(), c = await enqueue(), d = await enqueue()
  assert.equal(d.position, 3)
  await assert.rejects(enqueue(), { status: 429 })
  assert.equal((await enqueue(key)).id, a.id)
  await assert.rejects(cancelJob("other", a.id), { status: 404 })
  await cancelJob(owner, a.id)
  assert.ok(await jobCancelled(a.id))
  assert.equal(await claimJob(), null)
  await finishJob(a.id, "interrupted")
  assert.equal((await getJob(owner, a.id))?.status, "cancelled")
  await assert.rejects(stat(job.audio), { code: "ENOENT" })
  assert.equal((await claimJob())?.id, b.id)
  await cleanJobs(true)
  assert.equal((await getJob(owner, b.id))?.status, "error")
  await cancelJob(owner, c.id)
  assert.equal((await claimJob())?.id, d.id)
  await finishJob(d.id)
  assert.equal((await getJob(owner))?.status, "error")
})

test("visualizer permits a single claim from independent processes", async t => {
  await setup(t)
  const first = await enqueue()
  await enqueue()
  const claim = () => promisify(execFile)(process.execPath, ["--import", "tsx", "-e",
    "require('./lib/visualizer-jobs.ts').claimJob().then(job => console.log(job?.id || 'busy'))",
  ], { windowsHide: true })
  const results = await Promise.all([claim(), claim(), claim()])
  assert.deepEqual(results.map(r => r.stdout.trim()).sort(), [first.id, "busy", "busy"].sort())
})

test("visualizer cleans interrupted commits without deleting unrelated folders", async t => {
  const root = await setup(t)
  const orphan = path.join(root, randomUUID())
  const unrelated = path.join(root, randomUUID())
  await mkdir(orphan)
  await mkdir(unrelated)
  await writeFile(path.join(orphan, ".visualizer-upload"), "")
  await utimes(orphan, 0, 0)
  await utimes(unrelated, 0, 0)
  await cleanJobs()
  await assert.rejects(stat(orphan), { code: "ENOENT" })
  assert.ok((await stat(unrelated)).isDirectory())
})

test("visualizer stores only finished MP4, expires after one hour and refuses foreign downloads", async t => {
  const root = await setup(t)
  const { id } = await enqueue()
  const claimed = await claimJob()
  assert.ok(claimed)
  await writeFile(claimed.output, "recording")
  await finishJob(id)
  const done = await getJob(owner)
  assert.ok(done?.expiresAt && done.status === "ready")
  assert.deepEqual(await readdir(path.join(root, id)), ["result.mp4"])
  assert.equal(await downloadPath(owner, id), claimed.output)
  await assert.rejects(downloadPath("other", id), { status: 404 })
  assert.ok(!JSON.stringify(done).includes(owner))
  const until = done.expiresAt
  assert.ok(until - Date.now() > 3590_000)
  t.mock.method(Date, "now", () => until)
  await assert.rejects(downloadPath(owner, id), { status: 410 })
  await cleanJobs()
  assert.equal(await getJob(owner), null)
  await assert.rejects(stat(claimed.output), { code: "ENOENT" })
})

test("visualizer fails closed without heartbeat, a private folder or available disk", async t => {
  const root = await setup(t)
  process.env.VISUALIZER_JOB_ROOT = path.resolve("public/test")
  assert.throws(jobRoot, { status: 503 })
  process.env.VISUALIZER_JOB_ROOT = root
  process.env.VISUALIZER_MIN_FREE_BYTES = String(Number.MAX_SAFE_INTEGER)
  await assert.rejects(enqueue(), { status: 507 })
  process.env.VISUALIZER_MIN_FREE_BYTES = "1"
  await utimes(path.join(root, "heartbeat"), 0, 0)
  await assert.rejects(enqueue(), { status: 503 })
  assert.deepEqual(await readdir(root), ["heartbeat"])
})

test("visualizer stops chunked multipart after 121 MiB even without Content-Length", async t => {
  const root = await setup(t)
  const base = "https://example.test/api/visualizer/jobs"
  // Reuse a block of multipart padding to exercise the wire limit without writing 121 MiB to disk.
  const block = new Uint8Array(1024 ** 2)
  let chunks = 0
  let cancelled = false
  const stream = new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(new TextEncoder().encode("--test--\r\n")) },
    pull(c) { if (++chunks > 140) c.close(); else c.enqueue(block) },
    cancel() { cancelled = true },
  })
  const headers = { "content-type": "multipart/form-data; boundary=test", "transfer-encoding": "chunked" }
  const init = { headers, method: "POST", body: stream, duplex: "half" as const }
  const request = new NextRequest(base, init)
  assert.equal(request.headers.get("content-length"), null)
  const response = await POST(request)
  assert.equal(response.status, 413)
  assert.ok(cancelled && chunks >= 121 && chunks < 140)
  assert.deepEqual(await readdir(root), ["heartbeat"])
})

test("visualizer API restores the HttpOnly owner, validates uploads and streams the result privately", async t => {
  const root = await setup(t)
  const base = "https://example.test/api/visualizer/jobs"
  const first = await latest(new NextRequest(base))
  assert.equal(await first.json(), null)
  const setCookie = first.headers.get("set-cookie")!
  assert.match(setCookie, /HttpOnly/i)
  assert.match(setCookie, /Secure/i)
  const cookie = setCookie.split(";")[0]
  const headers = { cookie }
  const wav = new Uint8Array(16044)
  const bytes = Buffer.from(wav.buffer)
  bytes.write("RIFF"); bytes.writeUInt32LE(16036, 4); bytes.write("WAVEfmt ", 8)
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(16000, 28); bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(16000, 40)
  const body = new FormData()
  body.set("requestId", randomUUID())
  body.set("settings", JSON.stringify(settings))
  body.set("audio", new Blob(["broken"]), "test.wav")
  const send = () => POST(new NextRequest(base, { method: "POST", headers, body }))
  assert.equal((await send()).status, 400)
  body.set("audio", new Blob([wav]), "test.wav")
  const onePixel = new Blob([Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64",
  )])
  body.set("cover", onePixel, "cover.jpg")
  assert.equal((await send()).status, 400)
  body.set("cover", onePixel, "cover.png")
  body.set("logo", onePixel, "logo.PNG")
  const created = await send()
  assert.equal(created.status, 202)
  assert.equal(created.headers.get("set-cookie")?.split(";")[0], cookie)
  assert.match(created.headers.get("set-cookie")!, /Max-Age=86400/i)
  const { id } = await created.json()
  assert.equal((await (await send()).json()).id, id)
  assert.equal((await (await latest(new NextRequest(base, { headers }))).json()).id, id)
  const params = { params: Promise.resolve({ id }) }
  const own = new NextRequest(base + "/" + id, { headers })
  const stranger = new NextRequest(base + "/" + id)
  assert.equal((await (await GET(own, params)).json()).status, "queued")
  assert.equal((await GET(stranger, params)).status, 404)
  assert.equal((await DELETE(stranger, params)).status, 404)
  assert.equal((await download(own, params)).status, 409)
  const job = await claimJob()
  assert.ok(job)
  assert.deepEqual(await readFile(job.audio), bytes)
  assert.equal(job.cover, path.join(root, id, "cover.png"))
  assert.equal(job.logo, path.join(root, id, "logo.png"))
  await reportJob(id, .42)
  const restored = await latest(new NextRequest(base, { headers }))
  assert.match(restored.headers.get("cache-control")!, /no-store/i)
  assert.deepEqual(await restored.json(), { id, status: "rendering", progress: .42 })
  assert.equal(await (await latest(new NextRequest(base))).json(), null)
  await writeFile(job.output, "mock MP4")
  await finishJob(id)
  assert.equal((await (await latest(new NextRequest(base, { headers }))).json()).status, "ready")
  assert.equal((await download(stranger, params)).status, 404)
  const video = await download(own, params)
  assert.equal(video.headers.get("content-type"), "video/mp4")
  assert.equal(await video.text(), "mock MP4")
  assert.ok(!(await readdir(root)).some(name => name.startsWith(".incoming")))
})
