import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readdir, readFile, rm, truncate, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import sharp from "sharp"
import { prepareMedia } from "../../scripts/visualizer/media"

const ffmpeg = process.env.VISUALIZER_FFMPEG || "ffmpeg"
const ffprobe = process.env.VISUALIZER_FFPROBE || "ffprobe"
const skip = [ffmpeg, ffprobe].some(tool => spawnSync(tool, ["-version"], { windowsHide: true }).status !== 0)
  ? "Нужны FFmpeg и FFprobe" : false

async function setup(t: TestContext) {
  const base = await mkdtemp(join(process.cwd(), ".visualizer-media-"))
  t.after(() => rm(base, { recursive: true, force: true, maxRetries: 2 }))
  const dir = join(base, "result")
  await mkdir(dir)
  const audio = join(base, "аудио без расширения")
  const signal = new AbortController().signal
  const job = { audio, settings: { start: 0.25, length: 1 } }
  return { base, dir, signal, job, sound: join(dir, "sound.wav") }
}

// Diagnostic PCM. Each test can place a marker on either side of a cut.
function pcm(hz: number, channels: number, seconds = 2) {
  const size = seconds * hz * channels * 2
  const wav = Buffer.alloc(44 + size)
  wav.write("RIFF")
  wav.writeUInt32LE(36 + size, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(channels, 22)
  wav.writeUInt32LE(hz, 24)
  wav.writeUInt32LE(hz * channels * 2, 28)
  wav.writeUInt16LE(channels * 2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(size, 40)
  return wav
}

test("visualizer media rejects URLs, disguised playlists, oversized files and invalid ranges", async t => {
  const { dir, signal, job } = await setup(t)
  for (const audio of ["https://example.invalid/a.wav", "file:///tmp/a.wav", "\\\\server\\a.wav", "pipe:0"]) {
    await assert.rejects(prepareMedia({ ...job, audio }, dir, signal), /локальный/)
  }
  for (const start of [-0.01, 600, NaN, Infinity]) {
    await assert.rejects(prepareMedia({ ...job, settings: { start, length: 1 } }, dir, signal), /фрагмент/)
  }
  await writeFile(job.audio, "#EXTM3U\nhttps://example.invalid/a.wav")
  await assert.rejects(prepareMedia(job, dir, signal), /MP3/)
  await truncate(job.audio, 80 * 1024 ** 2 + 1)
  await assert.rejects(prepareMedia(job, dir, signal), /80 МБ/)
  await assert.rejects(prepareMedia(job, dir, AbortSignal.abort()), { name: "AbortError" })
  assert.deepEqual(await readdir(dir), [])
})

test("visualizer media selects precisely the requested stereo frames and normalizes artwork", { skip }, async t => {
  const { base, dir, signal, job, sound } = await setup(t)
  const wav = pcm(44100, 2)
  job.settings = { start: 0.006, length: 1.006 }
  const first = 44 + Math.round(job.settings.start * 44100) * 4
  const end = first + Math.round(job.settings.length * 44100) * 4
  wav.writeInt16LE(99, first - 2)
  wav.writeInt16LE(23, first)
  wav.writeInt16LE(-17, end - 2)
  wav.writeInt16LE(-99, end)
  await writeFile(job.audio, wav)
  const cover = join(base, "cover")
  const logo = join(base, "logo")
  const image = sharp({ create: { width: 2400, height: 1200, channels: 4, background: "#12345680" } })
  await writeFile(cover, await image.clone().jpeg().toBuffer())
  await writeFile(logo, await image.clone().webp().toBuffer())
  await prepareMedia({ ...job, cover, logo }, dir, signal)
  const output = await readFile(sound)
  assert.equal(output.readUInt16LE(22), 2)
  assert.equal(output.readUInt32LE(24), 44100)
  assert.equal(output.readUInt16LE(34), 16)
  assert.deepEqual(output.subarray(44), wav.subarray(first, end))
  for (const [file, width] of [["cover", 2048], ["logo", 600]] as const) {
    const info = await sharp(join(dir, file)).metadata()
    assert.equal(info.format, "png")
    assert.equal(info.width, width)
    assert.equal(info.height, width / 2)
    if (file === "logo") assert.ok(info.hasAlpha)
  }
})

test("visualizer media cuts before resampling so adjacent samples stay silent", { skip }, async t => {
  const { dir, signal, job, sound } = await setup(t)
  const wav = pcm(48000, 1)
  job.settings.length = 1.013
  wav.writeInt16LE(32767, 44 + (12000 - 1) * 2)
  wav.writeInt16LE(-32768, 44 + (12000 + 48624) * 2)
  await writeFile(job.audio, wav)
  await prepareMedia(job, dir, signal)
  const output = await readFile(sound)
  assert.equal(output.readUInt16LE(22), 1)
  assert.equal(output.readUInt32LE(24), 44100)
  assert.equal(output.length, 44 + Math.round(44100 * job.settings.length) * 2)
  assert.ok(output.subarray(44).every(v => v === 0))
})

test("visualizer media verifies actual track length, channels and image contents before publishing", { skip }, async t => {
  const { base, dir, signal, job } = await setup(t)
  await writeFile(job.audio, pcm(8000, 1, 601))
  await assert.rejects(prepareMedia(job, dir, signal), /10 минут/)
  await writeFile(job.audio, pcm(8000, 1, 1))
  await assert.rejects(prepareMedia(job, dir, signal), /фрагмент/)
  await writeFile(job.audio, pcm(44100, 3))
  await assert.rejects(prepareMedia(job, dir, signal), /стерео/)
  await writeFile(job.audio, pcm(44100, 1))
  const cover = join(base, "cover.png")
  await writeFile(cover, "<svg></svg>")
  await assert.rejects(prepareMedia({ ...job, cover }, dir, signal), /изображение/)
  await truncate(cover, 20 * 1024 ** 2 + 1)
  await assert.rejects(prepareMedia({ ...job, cover }, dir, signal), /20 МБ/)
  assert.deepEqual(await readdir(dir), [])
})

test("visualizer media accepts compressed formats without filename extensions", { skip }, async t => {
  const { base, signal, job } = await setup(t)
  const source = join(base, "pcm.wav")
  await writeFile(source, pcm(44100, 1))
  for (const fmt of ["mp3", "flac", "ipod", "ogg"]) {
    const dir = join(base, fmt)
    await mkdir(dir)
    const result = spawnSync(ffmpeg, ["-v", "error", "-y", "-i", source, "-threads", "1", "-f", fmt, job.audio], { windowsHide: true })
    assert.equal(result.status, 0, result.stderr.toString())
    await prepareMedia(job, dir, signal)
    assert.equal((await readFile(join(dir, "sound.wav"))).length, 44 + 44100 * 2)
  }
})

test("visualizer media releases partial files after cancellation and preserves earlier outputs", { skip }, async t => {
  const { dir, job, sound, signal } = await setup(t)
  const control = new AbortController()
  await writeFile(job.audio, pcm(44100, 2))
  const pending = prepareMedia(job, dir, control.signal)
  const timer = setTimeout(() => control.abort(), 5)
  t.after(() => clearTimeout(timer))
  await assert.rejects(pending, { name: "AbortError" })
  assert.deepEqual(await readdir(dir), [])
  await writeFile(sound, "original")
  await assert.rejects(prepareMedia(job, dir, signal), { code: "EEXIST" })
  assert.equal(await readFile(sound, "utf8"), "original")
})
