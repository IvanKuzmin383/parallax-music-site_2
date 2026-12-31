import test from "node:test"
import assert from "node:assert/strict"
import { POST } from "../../app/api/tools/artist-name-check/route"
import { createArtistSearch, searchLink } from "./artist-search"
import { clearArtistName, keepArtistName, readArtistName } from "./artist-handoff"

test("Один профиль в разных написаниях и два артиста с одинаковым именем", async () => {
  const page = {
    profiles: ["Kino", "КИНО", "КИНО", "Своё Кино", "Кинотеатр"].map((name, i) => ({
      name, id: String(i + 1), url: "https://music.yandex.ru/artist/" + (i + 1),
    })),
    truncated: true,
  }
  const engine = createArtistSearch(async () => page)
  const report = await engine.check("yandex", ["Кино", "Kino"])
  assert.deepEqual(report.matches.map((m) => [m.id, m.kind]), [["2", "exact"], ["3", "exact"], ["1", "variant"]])
  assert.equal(report.checked, 2)
  assert.ok(report.truncated)
})

test("Успешные ответы Apple объединяются и кэшируются, ошибки и другие площадки не сохраняются", async () => {
  let calls = 0, clock = 0
  const engine = createArtistSearch(async (_, term) => {
    calls++
    if (term === "Ошибка") throw new Error()
    return { profiles: [], truncated: false }
  }, () => clock)
  await Promise.all([engine.check("apple", ["Кино"]), engine.check("apple", ["КИНО"])])
  assert.equal(calls, 1)
  const partial = await engine.check("apple", ["Кино", "Ошибка"])
  assert.equal(partial.checked, 1)
  assert.equal((await engine.check("apple", ["Ошибка"])).checked, 0)
  assert.equal(calls, 3)
  await engine.check("yandex", ["Кино"])
  await engine.check("yandex", ["Кино"])
  assert.equal(calls, 5)
  clock += 181000
  await engine.check("apple", ["Кино"])
  assert.equal(calls, 6)
})

test("Лимиты по посетителю и каталогу независимы и сбрасываются через минуту", async () => {
  let clock = 100
  const engine = createArtistSearch(async () => ({ profiles: [], truncated: false }), () => clock)
  for (let i = 0; i < 15; i++) assert.ok(engine.allow("test"))
  assert.equal(engine.allow("test"), false)
  assert.ok(engine.allow("other"))
  for (let i = 0; i < 16; i++) assert.equal((await engine.check("apple", [String(i)])).checked, 1)
  assert.equal((await engine.check("apple", ["17"])).limited, true)
  assert.equal((await engine.check("apple", ["1"])).checked, 1)
  assert.equal((await engine.check("yandex", ["17"])).limited, false)
  clock += 60_001
  assert.ok(engine.allow("test"))
  assert.equal((await engine.check("apple", ["17"])).checked, 1)
})

test("Не передаём имена по ссылкам как дополнительные параметры", () => {
  const name = "Арт / A + B & #"
  assert.equal(new URL(searchLink("apple", name)).searchParams.get("term"), name)
  assert.equal(new URL(searchLink("yandex", name)).searchParams.get("text"), name)
  assert.equal(new URL(searchLink("spotify", name)).pathname, "/search/" + encodeURIComponent(name) + "/artists")
})

test("Публичный маршрут отклоняет неверные данные, нераскрытые каталоги и сбои", async (t) => {
  const env = process.env
  process.env = { ...env, ARTIST_CHECK_YANDEX_APPROVED: "false", ARTIST_CHECK_SPOTIFY_APPROVED: "false" }
  t.after(() => { process.env = env })
  const fetcher = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }))
  function post(body: unknown, headers: Record<string, string> = {}) {
    return POST(new Request("http://localhost/api/tools/artist-name-check", {
      method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
    }))
  }
  for (const catalog of ["spotify", "yandex", "constructor", "https://example.org"]) {
    assert.equal((await post({ name: "Альфа", catalog })).status, 403)
  }
  for (const name of ["", "  ", 42, "a".repeat(91), "x\u0000y"]) {
    assert.equal((await post({ name, catalog: "apple" })).status, 400)
  }
  const data = { name: "Alpha", catalog: "apple" }
  assert.equal((await post(data, { "sec-fetch-site": "cross-site" })).status, 403)
  assert.equal((await post(data, { "content-type": "text/plain" })).status, 415)
  assert.equal((await post({ ...data, extra: "a".repeat(4500) })).status, 400)
  assert.equal(fetcher.mock.calls.length, 0)
  const failure = await post(data)
  assert.equal(failure.status, 503)
  assert.equal(failure.headers.get("cache-control"), "private, no-store")
  assert.equal(fetcher.mock.calls.length, 1)
})

test("Разрешённые каналы получают варианты и отдают только подходящие профили", async (t) => {
  const env = process.env
  process.env = {
    ...env, ARTIST_CHECK_YANDEX_APPROVED: "true", ARTIST_CHECK_SPOTIFY_APPROVED: "true",
    SPOTIFY_CLIENT_ID: "fixture", SPOTIFY_CLIENT_SECRET: "fixture",
  }
  t.after(() => { process.env = env })
  const items = [{ id: "123", name: "КИНО" }, { id: "456", name: "Kino" }, { id: "789", name: "Кинотеатр" }]
  t.mock.method(globalThis, "fetch", async (raw: string) => {
    const url = new URL(raw)
    if (url.hostname === "accounts.spotify.com") return Response.json({ access_token: "fixture-token", expires_in: 30 })
    if (url.hostname === "api.spotify.com") return Response.json({ artists: { items, total: 3 } })
    if (url.hostname === "api.music.yandex.net") return Response.json({ result: { artists: { total: 3, results: items } } })
    if (url.hostname === "itunes.apple.com") return Response.json({
      resultCount: 3, results: items.map((item) => ({ artistId: Number(item.id), artistName: item.name })),
    })
    throw new Error("Неизвестный каталог")
  })
  for (const catalog of ["apple", "yandex", "spotify"]) {
    const res = await POST(new Request("http://localhost/api/tools/artist-name-check", {
      method: "POST", headers: { "content-type": "application/json", "x-real-ip": "127.0.0.2" },
      body: JSON.stringify({ catalog, name: "Кино" }),
    }))
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.equal(data.checked, 2)
    assert.deepEqual(data.matches.map((m: { kind: string }) => m.kind), ["exact", "variant"])
    assert.doesNotMatch(JSON.stringify(data), /fixture|Кинотеатр/)
  }
})

test("Имя передаётся только в этой вкладке, удаляется после выбора и истекает", (t) => {
  const store = new Map<string, string>()
  const existing = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    setItem: (k: string, v: string) => store.set(k, v),
    getItem: (k: string) => store.get(k) ?? null,
    removeItem: (k: string) => store.delete(k),
  } })
  t.after(() => {
    if (existing) Object.defineProperty(globalThis, "sessionStorage", existing)
    else Reflect.deleteProperty(globalThis, "sessionStorage")
  })
  let now = 1000
  t.mock.method(Date, "now", () => now)
  assert.equal(keepArtistName(" Кино "), true)
  assert.equal(readArtistName()?.name, "Кино")
  clearArtistName()
  assert.equal(readArtistName(), null)
  keepArtistName("Kino")
  now += 1_800_000
  assert.equal(readArtistName(), null)
  assert.equal(store.size, 0)
})
