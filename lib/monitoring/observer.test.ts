import assert from "node:assert/strict"
import test from "node:test"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runObserver, testOwnerChannel } from "./observer"
import { stateSchema } from "./watch"

const env = {
  MONITOR_SITE_URL: "https://example.invalid",
  MONITOR_SECRET: "x".repeat(32),
  TELEGRAM_CHAT_ID: "-500",
  TELEGRAM_BOT_TOKEN: "staff-token",
  OWNER_TELEGRAM_BOT_TOKEN: "owner-token",
  OWNER_TELEGRAM_CHAT_ID: "100",
}
const healthy = () => ({
  version: 1, at: Date.now(), database: true, maintenance: false, crons: [],
  disks: [{ kind: "app", freePercent: 50, freeBytes: 500, inodesPercent: null }],
  notifications: { failed: 0, forms: 0, delayed: 0, ready: 0 },
  payments: { pending: 0, failed: 0, unfulfilled: 0 }, cleanupReview: 0,
})

test("без адреса владельца, при совпадении с общим чатом и неверном адресе сайта нет запросов", async t => {
  const net = t.mock.method(globalThis, "fetch", async () => { throw new Error("network") })
  for (const invalid of [
    { OWNER_TELEGRAM_CHAT_ID: "" }, { OWNER_TELEGRAM_CHAT_ID: "-500" },
    { OWNER_TELEGRAM_CHAT_ID: "0" }, { OWNER_TELEGRAM_CHAT_ID: "@public" },
    { OWNER_TELEGRAM_BOT_TOKEN: "", TELEGRAM_BOT_TOKEN: "" }, { MONITOR_SECRET: "short" },
    { CRON_SECRET: env.MONITOR_SECRET }, { MONITOR_SITE_URL: "http://example.invalid" },
    { MONITOR_SITE_URL: "https://user@example.invalid/?secret=x" }, { MONITOR_STATE_FILE: "local.json" },
    { MONITOR_CRON_MINUTES: '{"notifications":0}' }, { MONITOR_MIN_FREE_BYTES: "-1" },
  ]) {
    await assert.rejects(runObserver({ ...env, MONITOR_STATE_FILE: join(tmpdir(), "state.json"), ...invalid }, false))
  }
  assert.equal(net.mock.callCount(), 0)
})

test("существующий админский чат требует явного выбора, тест отправляет ровно одно сообщение", async t => {
  const admin = {
    TELEGRAM_BOT_TOKEN: env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_CHAT_ID: env.TELEGRAM_CHAT_ID,
    MONITOR_SITE_URL: env.MONITOR_SITE_URL,
  }
  const net = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.telegram.org/botstaff-token/sendMessage")
    assert.equal(init.redirect, "error")
    const body = JSON.parse(String(init.body))
    assert.equal(body.chat_id, admin.TELEGRAM_CHAT_ID)
    assert.match(body.text, /example\.invalid/)
    assert.match(body.text, /тестовое сообщение/)
    assert.ok(!body.text.includes(admin.TELEGRAM_BOT_TOKEN))
    return Response.json({ ok: true })
  })
  const configured = { ...admin, MONITOR_USE_ADMIN_CHAT: "1" }
  for (const invalid of [
    admin, { ...admin, MONITOR_USE_ADMIN_CHAT: "yes" }, { ...env, MONITOR_USE_ADMIN_CHAT: "1" },
    { ...configured, TELEGRAM_CHAT_ID: "" }, { ...configured, TELEGRAM_CHAT_ID: "@public" },
    { ...configured, TELEGRAM_BOT_TOKEN: "" }, { ...configured, MONITOR_SITE_URL: "https://example.invalid/?key=xx" },
  ]) await assert.rejects(testOwnerChannel(invalid))
  assert.equal(net.mock.callCount(), 0)
  await testOwnerChannel(configured)
  assert.equal(net.mock.callCount(), 1)
})

test("отказ Telegram при проверке доставки не приводит к повторам", async t => {
  const net = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: false }))
  await assert.rejects(testOwnerChannel(env), /Telegram/)
  assert.equal(net.mock.callCount(), 1)
})

test("повтор после отказа Telegram, сохранение состояния и одно сообщение о восстановлении", async t => {
  const dir = await mkdtemp(join(tmpdir(), "owner-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, "state.json")
  const config = { ...env, MONITOR_STATE_FILE: file }
  const pages: RequestInit[] = []
  const checks: Array<[string, RequestInit]> = []
  const delivered: Array<{ chat_id: string; text: string }> = []
  let failing = true
  let attempts = 0
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === config.MONITOR_SITE_URL + "/") {
      pages.push(init)
      return new Response()
    }
    if (url.startsWith(config.MONITOR_SITE_URL + "/api/monitoring/health")) {
      checks.push([url, init])
      const data = healthy()
      if (failing) data.notifications.delayed = 5
      return Response.json({ ...data, hidden: "contact@example.invalid" })
    }
    assert.equal(url, "https://api.telegram.org/botowner-token/sendMessage")
    assert.equal(init.redirect, "error")
    const body = JSON.parse(String(init.body))
    assert.equal(body.chat_id, config.OWNER_TELEGRAM_CHAT_ID)
    assert.equal(body.parse_mode, undefined)
    assert.doesNotMatch(JSON.stringify(body), /staff-token|contact@|xxxxx/)
    attempts++
    if (attempts === 1) return Response.json({ ok: false })
    if (attempts === 2) return Response.json({ ok: false }, { status: 503 })
    delivered.push(body)
    return Response.json({ ok: true })
  })

  const dry = await runObserver({ ...config, OWNER_TELEGRAM_CHAT_ID: "" }, true)
  assert.deepEqual(dry.signals, ["delayed"])
  assert.doesNotMatch(JSON.stringify(dry), /contact@|xxxxx/)
  assert.deepEqual(await readdir(dir), [])
  assert.equal(attempts, 0)
  for (let i = 0; i < 2; i++) {
    await assert.rejects(runObserver(config, false), /Telegram/)
    const raw = await readFile(file, "utf8")
    assert.doesNotMatch(raw, /token|xxxxx|contact@/)
    assert.equal(stateSchema.parse(JSON.parse(raw)).issues.delayed?.sent, false)
  }
  await runObserver(config, false)
  await runObserver(config, false)
  assert.equal(delivered.length, 1)
  assert.match(delivered[0].text, /Тревога.+5/)
  failing = false
  await runObserver(config, false)
  await runObserver(config, false)
  assert.equal(delivered.length, 2)
  assert.match(delivered[1].text, /В норме/)
  assert.equal(attempts, 4)
  assert.equal(pages.length, 7)
  assert.equal(checks.length, 7)
  assert.equal(checks.filter(([url]) => url.endsWith("?payments=1")).length, 2)
  for (const page of pages) {
    assert.equal(page.method, "HEAD")
    assert.equal(page.headers, undefined)
    assert.equal(page.redirect, "error")
  }
  for (const [url, check] of checks) {
    assert.equal(new Headers(check.headers).get("authorization"), "Bearer " + env.MONITOR_SECRET)
    assert.doesNotMatch(url, /xxxxx/)
    assert.equal(check.redirect, "error")
  }
  const state = await readFile(file, "utf8")
  await assert.rejects(runObserver({ ...config, MONITOR_SITE_URL: "https://other.invalid" }, false))
  assert.equal(await readFile(file, "utf8"), state)
  await writeFile(file, "invalid state")
  await assert.rejects(runObserver(config, false))
  assert.equal(await readFile(file, "utf8"), "invalid state")
})

test("устаревший, ошибочный или неполный ответ не подтверждает доступность датчиков", async t => {
  let response = new Response()
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) =>
    init.method === "HEAD" ? new Response() : response)
  for (response of [
    Response.json({ ...healthy(), at: Date.now() - 150_000 }),
    Response.json({ ...healthy(), database: undefined }),
    Response.json(healthy(), { status: 401 }),
    new Response("html"),
  ]) {
    const result = await runObserver(env, true)
    assert.equal(result.available, false)
    assert.deepEqual(result.signals, ["probe"])
  }
})

test("журнал стейджа хранит состояние без отправки сообщений и недоступен на другом домене", async t => {
  const dir = await mkdtemp(join(tmpdir(), "stage-observer-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, "state.json")
  const config = { ...env, MONITOR_STATE_FILE: file }
  const net = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).origin, "https://radioy.ru")
    return init.method === "HEAD" ? new Response(null) : Response.json(healthy())
  })
  await assert.rejects(runObserver(config, false, true), /stage only/)
  config.MONITOR_SITE_URL = "https://radioy.ru"
  await runObserver(config, false, true)
  const first = stateSchema.parse(JSON.parse(await readFile(file, "utf8")))
  first.since -= 3 * 60_000
  await writeFile(file, JSON.stringify(first))
  const result = await runObserver(config, false, true)
  assert.ok(result.signals.includes("notifications"))
  assert.equal(net.mock.callCount(), 4)
})
