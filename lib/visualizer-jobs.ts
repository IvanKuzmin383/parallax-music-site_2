import { createHash, randomUUID } from "node:crypto"
import { constants, mkdir, open, readFile, readdir, realpath, rename, rm, rmdir, stat, statfs, unlink, writeFile } from "node:fs/promises"
import path from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import type { RenderSettings } from "./public-tools/studio/settings"

const hour = 3600_000
export const visualizerUploadLimit = 121 * 1024 ** 2
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const full = "Очередь экспорта заполнена. Повторите попытку позже."
const offline = "Сервер экспорта пока недоступен. Повторите попытку позже."
const noSpace = "На сервере недостаточно места для экспорта. Попробуйте позже."
const interrupted = "Сервер прервал обработку. Запустите экспорт ещё раз."

export class JobError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export type JobStatus = {
  id: string
  status: "queued" | "preparing" | "rendering" | "ready" | "cancelled" | "error"
  progress: number
  position?: number
  expiresAt?: number
  error?: string
}

type Inputs = { settings: RenderSettings; audio: string; cover?: string; logo?: string }
type Entry = JobStatus & {
  owner: string
  requestId: string
  inputs?: Inputs
  updated: number
  running?: boolean
}

function config(name: string, fallback: number) {
  const value = Number(process.env[name])
  return Number.isSafeInteger(value) && value > 0 ? value : fallback
}

function underPublic(dir: string) {
  const rel = path.relative(path.resolve("public"), dir)
  return !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep)
}

export function jobRoot() {
  const dir = process.env.VISUALIZER_JOB_ROOT?.trim()
    || (process.env.NODE_ENV !== "production" ? path.resolve("data", "visualizer-jobs") : "")
  if (!path.isAbsolute(dir) || path.resolve(dir) === path.parse(dir).root || underPublic(dir)) {
    throw new JobError(503, offline)
  }
  return path.resolve(dir)
}

const code = (error: unknown) => (error as NodeJS.ErrnoException)?.code
// Windows can hold a file open briefly after another process reads it over a
// Docker bind mount. Keep atomic rename semantics even when sharing is busy.
function sharingViolation(error: unknown) {
  return process.platform === "win32" && ["EPERM", "EACCES", "EBUSY"].includes(code(error) ?? "")
}
export async function publishInput(from: string, to: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rename(from, to)
    } catch (error) {
      if (!sharingViolation(error) || attempt >= 6) throw error
      await delay(20 * 2 ** attempt)
    }
  }
}
const ownerKey = (token: string) => createHash("sha256").update(token).digest("hex")
const manifest = () => path.join(jobRoot(), ".jobs.json")
function directory(id: string) {
  if (!uuid.test(id)) throw new JobError(404, "Задача не найдена.")
  return path.join(jobRoot(), id)
}

async function ensureRoot() {
  const dir = jobRoot()
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if (underPublic(await realpath(dir))) throw new JobError(503, offline)
  const gid = process.env.VISUALIZER_QUEUE_GID
  if (gid) {
    const root = await stat(dir)
    if (!root.gid || String(root.gid) !== gid || (root.mode & 0o2077) !== 0o2000) throw new JobError(503, offline)
  }
}

// The stage web process and the renderer run under different accounts.
// Only explicitly configured hosts share files via a private setgid directory.
async function shareWithRenderer(file: string, directory = false) {
  const gid = process.env.VISUALIZER_QUEUE_GID
  if (!gid) return
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    if (String(info.gid) !== gid || info.uid !== process.getuid?.() ||
        !(directory ? info.isDirectory() : info.isFile() && info.nlink === 1)) throw new JobError(503, offline)
    await handle.chmod(directory ? 0o2770 : 0o640)
  } finally {
    await handle.close()
  }
}

async function read(): Promise<Entry[]> {
  try {
    return JSON.parse(await readFile(manifest(), "utf8"))
  } catch (error) {
    if (code(error) === "ENOENT") return []
    throw error
  }
}

// mkdir locks the shared host directory across Next processes and the worker.
// Only unlink our own token. A stale contender cannot remove a newer non-empty lock.
async function lock() {
  const dir = path.join(jobRoot(), ".queue-lock")
  const token = path.join(dir, randomUUID())
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    try {
      await mkdir(dir, { mode: 0o700 })
      try {
        await shareWithRenderer(dir, true)
        await writeFile(token, "", { flag: "wx" })
      } catch (error) {
        await rmdir(dir).catch(() => {})
        throw error
      }
      return {
        check: () => stat(token),
        async release() {
          await unlink(token).catch(() => {})
          await rmdir(dir).catch(() => {})
        },
      }
    } catch (error) {
      if (code(error) !== "EEXIST" && !sharingViolation(error)) throw error
      const names = await readdir(dir).catch(() => [])
      const info = await stat(dir).catch(() => null)
      if (info && Date.now() - info.mtimeMs > 30_000) {
        for (const name of names) if (uuid.test(name)) await unlink(path.join(dir, name)).catch(() => {})
        await rmdir(dir).catch(() => {})
      }
      await delay(15 + Math.random() * 25)
    }
  }
  throw new JobError(503, "Очередь временно занята. Повторите попытку.")
}

async function update<T>(change: (jobs: Entry[]) => T | Promise<T>): Promise<T> {
  await ensureRoot()
  const lease = await lock()
  const tmp = manifest() + "." + randomUUID()
  try {
    const jobs = await read()
    const before = JSON.stringify(jobs)
    const result = await change(jobs)
    const after = JSON.stringify(jobs)
    if (before !== after) {
      await writeFile(tmp, after, { mode: 0o600, flag: "wx", flush: true })
      await shareWithRenderer(tmp)
      await lease.check()
      await publishInput(tmp, manifest())
    }
    return result
  } finally {
    await unlink(tmp).catch(() => {})
    await lease.release()
  }
}

async function enoughSpace(extraBytes = 0) {
  const disk = await statfs(jobRoot())
  const reserve = config("VISUALIZER_MIN_FREE_BYTES", 2 * 1024 ** 3)
  return disk.bavail * disk.bsize >= reserve + extraBytes
}

async function liveWorker() {
  const beat = await stat(path.join(jobRoot(), "heartbeat")).catch(() => null)
  return !!beat?.isFile() && Date.now() - beat.mtimeMs < 60_000
}

function view(job: Entry, jobs: Entry[]): JobStatus {
  const { id, status, progress, error, expiresAt } = job
  const position = status === "queued" ? jobs.filter(j => j.status === "queued").indexOf(job) + 1 : undefined
  return { id, status, progress, error, expiresAt, position }
}

function owned(jobs: Entry[], token: string, id: string) {
  const job = jobs.find(j => j.id === id && j.owner === ownerKey(token))
  if (!job) throw new JobError(404, "Задача не найдена.")
  if (job.expiresAt && job.expiresAt <= Date.now()) throw new JobError(410, "Срок хранения видео истёк.")
  return job
}

export async function getJob(token: string, id?: string) {
  const jobs = await read()
  if (id !== undefined) return view(owned(jobs, token, id), jobs)
  const owner = ownerKey(token)
  const job = jobs.findLast(j => j.owner === owner && (!j.expiresAt || j.expiresAt > Date.now()))
  return job ? view(job, jobs) : null
}

// Stage streams outside the lock. Publish their entire directory by rename
// before adding the immutable inputs to the queue. Failed uploads are private.
export async function submitJob(token: string, receive: (dir: string) => Promise<Inputs & { requestId: string }>) {
  const id = randomUUID()
  const staging = path.join(jobRoot(), ".incoming-" + id)
  const limit = config("VISUALIZER_QUEUE_LIMIT", 3)
  const owner = ownerKey(token)
  await update(async jobs => {
    const uploads = (await readdir(jobRoot())).filter(n => n.startsWith(".incoming-")).length
    if (uploads >= limit) throw new JobError(429, full)
    // Let an existing owner retry even if the worker has just gone offline.
    // Only the multipart requestId can distinguish a retry from a new order.
    if (!jobs.some(j => j.owner === owner)) {
      if (jobs.filter(j => j.status === "queued").length >= limit) throw new JobError(429, full)
      if (!await liveWorker()) throw new JobError(503, offline)
    }
    if (!await enoughSpace((uploads + 1) * visualizerUploadLimit)) throw new JobError(507, noSpace)
    await mkdir(staging, { mode: 0o700 })
  })
  let moved = false
  try {
    await shareWithRenderer(staging, true)
    // If the process dies between rename and manifest commit the reaper
    // can still identify this directory without touching unrelated UUIDs.
    await writeFile(path.join(staging, ".visualizer-upload"), "", { flag: "wx" })
    const { requestId, ...inputs } = await receive(staging)
    if (!uuid.test(requestId)) throw new JobError(400, "Неверный идентификатор запроса.")
    if (process.env.VISUALIZER_QUEUE_GID) {
      for (const name of await readdir(staging)) await shareWithRenderer(path.join(staging, name))
    }
    return await update(async jobs => {
      const prior = jobs.find(j => j.requestId === requestId && j.owner === owner && (!j.expiresAt || j.expiresAt > Date.now()))
      if (prior) return view(prior, jobs)
      if (jobs.filter(j => j.status === "queued").length >= limit) throw new JobError(429, full)
      if (!await liveWorker()) throw new JobError(503, offline)
      if (!await enoughSpace()) throw new JobError(507, noSpace)
      const job: Entry = { id, owner, requestId, inputs, status: "queued", progress: 0, updated: Date.now() }
      await publishInput(staging, directory(id))
      moved = true
      jobs.push(job)
      return view(job, jobs)
    })
  } catch (error) {
    if (moved) await rm(directory(id), { recursive: true, force: true })
    throw error
  } finally {
    if (!moved) await rm(staging, { recursive: true, force: true })
  }
}

// Only names generated by the upload route may be passed to the renderer.
function inputPath(id: string, name: string) {
  if (!/^(?:audio\.(?:mp3|wav|flac|m4a|ogg)|(?:cover|logo)\.(?:png|jpe?g|webp))$/.test(name)) {
    throw new JobError(400, "Проверьте форматы исходных файлов.")
  }
  return path.join(directory(id), name)
}

const outputPath = (id: string) => path.join(directory(id), "result.mp4")

function complete(job: Entry, status: "error" | "cancelled" | "ready", message?: string) {
  job.status = status
  job.updated = Date.now()
  job.expiresAt = job.updated + hour
  job.error = message
  if (status === "ready") job.progress = 1
  delete job.inputs
  delete job.running
}

async function discard(id: string, keepOutput = false) {
  const dir = directory(id)
  if (!keepOutput) return rm(dir, { recursive: true, force: true })
  for (const file of await readdir(dir)) {
    if (file !== "result.mp4") await rm(path.join(dir, file), { recursive: true, force: true })
  }
}

export async function cancelJob(token: string, id: string) {
  const job = await update(jobs => {
    const current = owned(jobs, token, id)
    if (current.running) {
      // Keep the worker slot until its processes and output handles have exited.
      current.status = "cancelled"
    } else if (current.status === "queued" || current.status === "ready") {
      complete(current, "cancelled")
    }
    return current
  })
  if (!job.running) await discard(id)
  return view(job, [])
}

export async function claimJob() {
  const picked = await update(async jobs => {
    if (jobs.some(job => job.running)) return null
    const job = jobs.find(job => job.status === "queued")
    if (!job?.inputs) return null
    if (!await enoughSpace()) {
      complete(job, "error", noSpace)
      return job
    }
    job.status = "preparing"
    job.running = true
    job.updated = Date.now()
    return job
  })
  if (!picked) return null
  const { id, inputs } = picked
  if (!inputs) {
    await discard(id)
    return null
  }
  return {
    id, settings: inputs.settings,
    audio: inputPath(id, inputs.audio),
    cover: inputs.cover && inputPath(id, inputs.cover),
    logo: inputs.logo && inputPath(id, inputs.logo),
    output: outputPath(id),
  }
}

export async function jobCancelled(id: string) {
  const job = (await read()).find(j => j.id === id)
  return !job?.running || job.status === "cancelled"
}

export async function reportJob(id: string, progress: number) {
  await update(jobs => {
    const job = jobs.find(j => j.id === id)
    if (!job?.running || job.status === "cancelled" || !Number.isFinite(progress)) return
    job.status = "rendering"
    job.updated = Date.now()
    job.progress = Math.max(job.progress, Math.min(.999, progress))
  })
}

export async function finishJob(id: string, error?: string) {
  const job = await update(async jobs => {
    const current = jobs.find(j => j.id === id)
    if (!current?.running) return null
    const output = !error && await stat(outputPath(id)).catch(() => null)
    if (current.status === "cancelled") complete(current, "cancelled")
    else if (!output || !output.isFile() || !output.size) {
      complete(current, "error", error || "Не удалось создать видео. Запустите экспорт ещё раз.")
    } else complete(current, "ready")
    return current
  })
  if (job) await discard(id, job.status === "ready")
}

export async function downloadPath(token: string, id: string) {
  const job = owned(await read(), token, id)
  if (job.status !== "ready") throw new JobError(409, "Видео пока недоступно.")
  return outputPath(id)
}

export async function cleanJobs(recover = false) {
  const now = Date.now()
  const disposable = await update(jobs => {
    const ids: string[] = []
    for (let i = jobs.length - 1; i >= 0; i--) {
      const job = jobs[i]
      if (job.running && (recover || now - job.updated > hour)) {
        if (job.status === "cancelled") complete(job, "cancelled")
        else complete(job, "error", interrupted)
        ids.push(job.id)
      }
      if (job.expiresAt && job.expiresAt <= now) {
        ids.push(job.id)
        jobs.splice(i, 1)
      }
    }
    return ids
  })
  for (const id of disposable) await discard(id)

  // Remove abandoned uploads, interrupted atomic commits and orphaned output.
  const entries = await readdir(jobRoot(), { withFileTypes: true })
  const latest = await read()
  for (const entry of entries) {
    const name = entry.name
    const job = latest.find(j => j.id === name)
    const dir = path.join(jobRoot(), name)
    if (job) {
      if (entry.isDirectory() && !job.running && job.status !== "queued") await discard(name, job.status === "ready").catch(() => {})
    } else if (uuid.test(name) || /^(?:\.incoming-|\.jobs\.json\.)[a-f0-9-]{36}$/.test(name)) {
      if (uuid.test(name) && (!entry.isDirectory() || !await stat(path.join(dir, ".visualizer-upload")).catch(() => null))) continue
      const info = await stat(dir).catch(() => null)
      if (info && now - info.mtimeMs > hour) await rm(dir, { recursive: true, force: true })
    }
  }
}
