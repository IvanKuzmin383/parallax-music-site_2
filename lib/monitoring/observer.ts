import { readFile, rename, writeFile } from "node:fs/promises"
import { isAbsolute } from "node:path"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { sendTelegramText } from "../telegram"
import { cronNames, snapshotSchema } from "./snapshot"
import {
  acknowledge, defaultIntervals, initialState, needsDeepCheck, observe, pendingMessage, stateSchema,
  type Observation, type WatchState,
} from "./watch"

type Env = Record<string, string | undefined>

function siteOrigin(env: Env) {
  const url = new URL(env.MONITOR_SITE_URL ?? "")
  const local = ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("MONITOR_SITE_URL")
  }
  return url.origin
}

function readSettings(env: Env) {
  const origin = siteOrigin(env)
  const secret = env.MONITOR_SECRET?.trim()
  if (!secret || secret.length < 32 || secret === env.CRON_SECRET?.trim()) throw new Error("MONITOR_SECRET")
  const overrides = z.partialRecord(z.enum(cronNames), z.number().int().min(1).max(43200))
    .parse(JSON.parse(env.MONITOR_CRON_MINUTES || "{}"))
  const minFreeBytes = z.coerce.number().int().nonnegative().safe().parse(env.MONITOR_MIN_FREE_BYTES || 0)
  return { origin, secret, intervals: { ...defaultIntervals, ...overrides }, minFreeBytes }
}

function ownerChannel(env: Env) {
  const staff = env.MONITOR_USE_ADMIN_CHAT?.trim()
  if (staff && staff !== "0" && staff !== "1") throw new Error("MONITOR_USE_ADMIN_CHAT")
  const useAdminChat = staff === "1"
  const adminChat = env.TELEGRAM_CHAT_ID?.trim()
  const ownerChat = env.OWNER_TELEGRAM_CHAT_ID?.trim()
  const ownerToken = env.OWNER_TELEGRAM_BOT_TOKEN?.trim()
  // Два разных адресата в конфигурации нельзя разрешать выбором по умолчанию.
  if (useAdminChat && (ownerChat || ownerToken)) throw new Error("MONITOR_USE_ADMIN_CHAT")
  const chat = useAdminChat ? adminChat : ownerChat
  const token = ownerToken || env.TELEGRAM_BOT_TOKEN?.trim()
  if (!token || !chat || !/^-?[1-9]\d{0,18}$/.test(chat) || (!useAdminChat && chat === adminChat)) {
    throw new Error("OWNER_TELEGRAM_CHAT_ID / OWNER_TELEGRAM_BOT_TOKEN")
  }
  return async (message: string) => {
    const response = await sendTelegramText(token, chat, message)
    if (!response.ok || (await response.json())?.ok !== true) throw new Error("Telegram")
  }
}

/** Проверка доставки без запроса снимков, чтения состояния и повторной отправки. */
export async function testOwnerChannel(env: Env) {
  const host = new URL(siteOrigin(env)).hostname
  const send = ownerChannel(env)
  await send(`Parallax Music · ${host}\nПроверка технических оповещений. Это тестовое сообщение. Ничего делать не нужно.`)
}

async function measure(origin: string, secret: string, deep: boolean): Promise<Observation> {
  const common = { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(14_000) } as const
  const path = "/api/monitoring/health" + (deep ? "?payments=1" : "")
  const [page, snapshot] = await Promise.all([
    fetch(origin + "/", { ...common, method: "HEAD" }).catch(() => null),
    fetch(origin + path, { ...common, headers: { Authorization: "Bearer " + secret } })
      .then(async response => {
        if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return null
        const data = snapshotSchema.parse(await response.json())
        if (Math.abs(Date.now() - data.at) > 120_000) return null
        return data
      }).catch(() => null),
  ])
  return { status: page?.status ?? 0, retryAfter: Boolean(page?.headers.get("retry-after")), snapshot, deep }
}

async function loadState(path: string, origin: string) {
  try {
    const state = stateSchema.parse(JSON.parse(await readFile(path, "utf8")))
    if (state.origin !== origin) throw new Error("Wrong origin")
    return state
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return initialState(origin, Date.now())
    throw error
  }
}

async function saveState(path: string, state: WatchState) {
  const temp = path + "." + randomUUID() + ".tmp"
  await writeFile(temp, JSON.stringify(stateSchema.parse(state)), { mode: 0o600, flag: "wx" })
  await rename(temp, path)
}

/** Один запуск под внешней блокировкой flock. Состояние хранится на узле наблюдения. */
export async function runObserver(env: Env, dryRun: boolean, stageJournal = false) {
  const { origin, secret, intervals, minFreeBytes } = readSettings(env)
  const path = env.MONITOR_STATE_FILE || ""
  if (!dryRun && !isAbsolute(path)) throw new Error("MONITOR_STATE_FILE")
  if (stageJournal && (dryRun || origin !== "https://radioy.ru")) throw new Error("stage only")
  const send = dryRun || stageJournal ? null : ownerChannel(env)
  const state = dryRun ? initialState(origin, Date.now()) : await loadState(path, origin)
  const sample = await measure(origin, secret, needsDeepCheck(state, Date.now()))
  const now = Date.now()
  observe(state, sample, now, intervals, minFreeBytes)
  if (stageJournal) {
    // Отдельный журнал без Telegram. Состояние нужно для учёта пропущенных интервалов.
    const signals = Object.keys(state.issues)
    acknowledge(state)
    await saveState(path, state)
    return { available: Boolean(sample.snapshot), signals, sample }
  }
  if (!send) {
    return { available: Boolean(sample.snapshot), signals: Object.keys(state.issues), sample }
  }
  const message = pendingMessage(state, now)
  await saveState(path, state)
  if (message) {
    await send(message)
    acknowledge(state)
    await saveState(path, state)
  }
  return { available: Boolean(sample.snapshot), signals: Object.keys(state.issues), sent: !!message }
}
