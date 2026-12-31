import { execFile, spawn } from "node:child_process"
import { promisify } from "node:util"
import { randomUUID } from "node:crypto"
import { createReadStream } from "node:fs"
import { mkdir, readlink, readdir, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { dirname, join, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { bundle } from "@remotion/bundler"
import { makeCancelSignal, openBrowser, renderMedia, selectComposition } from "@remotion/renderer"
import { claimJob, cleanJobs, finishJob, jobCancelled, jobRoot, reportJob } from "../../lib/visualizer-jobs"
import { parseRenderSettings } from "../../lib/public-tools/studio/settings"
import { dimensions } from "../../lib/public-tools/studio/types"
import { verifyRenderLimits } from "./limits"
import { prepareMedia } from "./media"

type Job = NonNullable<Awaited<ReturnType<typeof claimJob>>>
const chrome = process.env.VISUALIZER_CHROME
let browser: Awaited<ReturnType<typeof openBrowser>> | undefined
let current: AbortController | undefined
let stopping = false
let serveUrl: string
const boot = Date.now()
const root = jobRoot()
const heartbeat = join(root, "heartbeat")

// Give this composition access to just the validated media for this job.
// There is no route from the site to this loopback-only server.
async function assets(dir: string) {
  const prefix = "/" + randomUUID() + "/"
  const server = createServer((req, res) => {
    const name = req.url?.startsWith(prefix) ? req.url.slice(prefix.length) : ""
    const font = /^fonts\/[a-z0-9-]+\.woff2$/.test(name)
    if (req.method !== "GET" || (!font && !["cover", "logo", "sound.wav"].includes(name))) {
      res.writeHead(404).end()
      return
    }
    res.setHeader("Access-Control-Allow-Origin", "*")
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("Content-Type", font ? "font/woff2" : name === "sound.wav" ? "audio/wav" : "image/png")
    const stream = createReadStream(join(font ? "public/visualizer" : dir, name))
    stream.on("error", () => res.destroy())
    res.on("close", () => stream.destroy())
    stream.pipe(res)
  })
  await new Promise<void>((ok, fail) => {
    server.once("error", fail)
    server.listen(0, "127.0.0.1", ok)
  })
  const addr = server.address()
  if (!addr || typeof addr === "string") throw new Error("Ошибка локального рендера")
  return {
    base: "http://127.0.0.1:" + addr.port + prefix,
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}

async function mux(dir: string, output: string, frames: number, signal: AbortSignal) {
  signal.throwIfAborted()
  await new Promise<void>((ok, fail) => {
    const child = spawn(
      process.env.VISUALIZER_FFMPEG || "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-n",
        "-threads",
        "2",
        "-i",
        join(dir, "video.mp4"),
        "-i",
        join(dir, "sound.wav"),
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-map_metadata",
        "-1",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-ac",
        "2",
        "-ar",
        "48000",
        "-b:a",
        "256k",
        "-af",
        "apad",
        "-t",
        (frames / 30).toFixed(7),
        "-threads",
        "2",
        "-movflags",
        "+faststart",
        output,
      ],
      { windowsHide: true, stdio: "ignore" }
    )
    const stop = () => child.kill("SIGKILL")
    signal.addEventListener("abort", stop, { once: true })
    child.once("error", fail)
    child.once("close", (code) => {
      signal.removeEventListener("abort", stop)
      if (code === 0) ok()
      else fail(new Error("Не удалось объединить звук и видео"))
    })
  })
}

// Reject an incomplete mux or an incompatible compositor before making a job downloadable.
async function checkResult(job: Job, frames: number, signal: AbortSignal) {
  const { stdout } = await promisify(execFile)(
    process.env.VISUALIZER_FFPROBE || "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_name,width,height,pix_fmt,r_frame_rate,nb_frames,duration,sample_rate,channels",
      "-of",
      "json",
      job.output,
    ],
    { encoding: "utf8", windowsHide: true, signal, timeout: 30000, maxBuffer: 32768 }
  )
  const [v, a] = JSON.parse(stdout).streams
  const { width, height } = dimensions(job.settings.ratio, job.settings.fullHD)
  if (
    v?.codec_name !== "h264" ||
    v.pix_fmt !== "yuv420p" ||
    v.r_frame_rate !== "30/1" ||
    v.width !== width ||
    v.height !== height ||
    Number(v.nb_frames) !== frames ||
    a?.codec_name !== "aac" ||
    a.channels !== 2 ||
    a.sample_rate !== "48000" ||
    ![v, a].every((stream) => Math.abs(Number(stream.duration) - frames / 30) < 0.024)
  ) {
    throw new Error("Проверка MP4 после рендера не пройдена.")
  }
}

async function closeBrowser() {
  const instance = browser
  browser = undefined
  await instance?.close({ silent: true }).catch(() => {})
}

async function render(job: Job) {
  const started = Date.now()
  const { id, output } = job
  const dir = join(dirname(output), "render-" + randomUUID())
  const controller = (current = new AbortController())
  const { signal } = controller
  const { cancelSignal, cancel } = makeCancelSignal()
  signal.addEventListener("abort", cancel, { once: true })
  let progress = 0,
    reported = 0,
    timedOut = false
  let checking = false
  const poll = setInterval(async () => {
    if (checking) return
    checking = true
    try {
      if (await jobCancelled(id)) controller.abort()
      else if (progress > reported) {
        reported = progress
        await reportJob(id, reported)
      }
    } catch {
      controller.abort()
    } finally {
      checking = false
    }
  }, 600)
  const timeout = setTimeout(
    () => {
      timedOut = true
      controller.abort()
    },
    1000 * (180 + job.settings.length * 18)
  )
  let source: Awaited<ReturnType<typeof assets>> | undefined
  let failure: string | undefined
  let preparing = true
  try {
    await verifyRenderLimits()
    const config = parseRenderSettings(job.settings)
    await mkdir(dir, { mode: 0o700 })
    await prepareMedia(job, dir, signal)
    preparing = false
    signal.throwIfAborted()
    source = await assets(dir)
    browser ??= await openBrowser("chrome", { browserExecutable: chrome })
    const options = {
      serveUrl,
      puppeteerInstance: browser,
      browserExecutable: chrome,
      timeoutInMilliseconds: 90000,
      inputProps: { base: source.base, config, cover: !!job.cover, logo: !!job.logo },
    }
    signal.throwIfAborted()
    const composition = await selectComposition({ ...options, id: "Visualizer" })
    signal.throwIfAborted()
    await reportJob(id, 0)
    await renderMedia({
      ...options,
      composition,
      outputLocation: join(dir, "video.mp4"),
      cancelSignal,
      codec: "h264",
      pixelFormat: "yuv420p",
      colorSpace: "bt709",
      muted: true,
      concurrency: 2,
      x264Preset: "veryfast",
      crf: 17,
      jpegQuality: 95,
      ffmpegOverride: ({ args }) => [...args.slice(0, -1), "-threads", "2", args[args.length - 1]],
      onProgress: (p) => {
        progress = p.progress * 0.985
      },
    })
    await reportJob(id, 0.99)
    await mux(dir, output, composition.durationInFrames, signal)
    await checkResult(job, composition.durationInFrames, signal)
    signal.throwIfAborted()
  } catch (error) {
    const reason = error instanceof Error ? error.message : ""
    failure = timedOut
      ? "Время обработки истекло. Попробуйте сократить фрагмент."
      : preparing && /^[А-ЯЁ][^/\\\n]{1,140}$/.test(reason)
        ? reason
        : "Не удалось создать видео. Повторите экспорт."
    if (!signal.aborted) console.error("render error", id, reason.slice(0, 900))
    await closeBrowser()
  } finally {
    clearInterval(poll)
    clearTimeout(timeout)
    current = undefined
    source?.close()
    await finishJob(id, failure)
    console.log("job", id, failure ? "interrupted" : "complete", Date.now() - started, "ms")
  }
}

async function run() {
  await verifyRenderLimits()
  await mkdir(root, { recursive: true, mode: 0o700 })
  if (process.platform === "linux") {
    // flock --no-fork keeps the lock descriptor open until this process exits.
    const files = await readdir("/proc/self/fd")
    const paths = await Promise.all(files.map((fd) => readlink("/proc/self/fd/" + fd).catch(() => "")))
    if (!paths.includes(join(root, ".worker.lock"))) throw new Error("Запустите один воркер через flock по инструкции.")
  }
  for (const name of ["SIGINT", "SIGTERM"])
    process.on(name, () => {
      stopping = true
      current?.abort()
    })
  await cleanJobs(true)
  serveUrl = await bundle({
    entryPoint: resolve("scripts/visualizer/scene.tsx"),
    enableCaching: false,
    publicDir: null,
  })
  browser = await openBrowser("chrome", { browserExecutable: chrome })
  const beat = () => writeFile(heartbeat, String(Date.now()), { mode: 0o600 })
  await beat()
  console.log("ready in", Date.now() - boot, "ms")
  const alive = setInterval(() => {
    void beat().catch(() => {
      stopping = true
      current?.abort()
    })
  }, 10000)
  const cleanup = setInterval(() => {
    void cleanJobs().catch(() => console.warn("cleanup failed"))
  }, 30000)
  try {
    while (!stopping) {
      const job = await claimJob()
      if (job) await render(job)
      else await sleep(900)
    }
  } finally {
    clearInterval(alive)
    clearInterval(cleanup)
    await rm(heartbeat, { force: true })
  }
}

run()
  .catch((e) => {
    console.error("worker stopped", e)
    process.exitCode = 1
  })
  .finally(async () => {
    await closeBrowser()
    if (serveUrl) await rm(serveUrl, { recursive: true, force: true })
  })
