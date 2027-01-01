import { randomBytes } from "node:crypto"
import { appendFile, chmod, lstat, mkdir, readFile } from "node:fs/promises"
import { hostname } from "node:os"
import { resolve } from "node:path"
import { setTimeout as wait } from "node:timers/promises"
import { parseEnv } from "node:util"
import { runObserver } from "../lib/monitoring/observer"
import { tbankSiteOrigin } from "../lib/tbank-urls"

async function main() {
  const prepare = process.argv[2] === "--prepare"
  if (process.argv.length !== (prepare ? 3 : 2) ||
      hostname().split(".")[0] !== "8659557-ya635027" || process.cwd() !== "/var/www/parallaxmusic") {
    throw new Error("stage only")
  }
  const info = await lstat(".env")
  if (!info.isFile() || info.uid !== process.getuid?.()) throw new Error("owner")
  const raw = await readFile(".env", "utf8")
  const settings = parseEnv(raw)
  if (tbankSiteOrigin({ ...settings, NODE_ENV: "production" }) !== "https://radioy.ru" || !settings.CRON_SECRET) {
    throw new Error("stage config")
  }
  let secret = settings.MONITOR_SECRET?.trim()
  if (prepare && !secret && !/^\s*(?:export\s+)?MONITOR_SECRET\s*=/m.test(raw)) {
    secret = randomBytes(32).toString("hex")
    await chmod(".env", 0o600)
    await appendFile(".env", "\nMONITOR_SECRET=" + secret + "\n")
  }
  if (!secret || secret.length < 32 || secret === settings.CRON_SECRET.trim()) throw new Error("key")
  if (prepare) {
    console.log("stage monitor config ready")
    return
  }

  const dir = resolve(".stage-monitor")
  await mkdir(dir, { mode: 0o700, recursive: true })
  const config = {
    MONITOR_SECRET: secret, MONITOR_SITE_URL: "https://radioy.ru", MONITOR_STATE_FILE: resolve(dir, "journal.json"),
  }
  for (;;) {
    const start = Date.now()
    try {
      const { sample, signals } = await runObserver(config, false, true)
      console.log(JSON.stringify({
        at: new Date(start).toISOString(), http: sample?.status, db: sample?.snapshot?.database ?? null,
        deep: sample?.deep, queues: sample?.snapshot?.workQueues, signals,
      }))
    } catch {
      console.error("[stage-monitor] Ошибка чтения или записи состояния")
    }
    await wait(Math.max(1_000, start + 60_000 - Date.now()))
  }
}

main().catch(() => {
  console.error("[stage-monitor] Проверьте хост, каталог и настройки стейджа")
  process.exitCode = 1
})
