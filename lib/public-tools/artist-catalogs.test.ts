import test, { type TestContext } from "node:test"
import assert from "node:assert/strict"
import { enabledCatalogs, searchArtists } from "./artist-catalogs"

function mockCatalogs(t: TestContext, responses: Response[]) {
  const env = process.env
  process.env = {
    ...env,
    ARTIST_CHECK_YANDEX_APPROVED: "false",
    ARTIST_CHECK_SPOTIFY_APPROVED: "false",
    SPOTIFY_CLIENT_ID: "test-client",
    SPOTIFY_CLIENT_SECRET: "test-secret",
  }
  t.after(() => { process.env = env })
  const requests: { url: URL; options: RequestInit }[] = []
  t.mock.method(globalThis, "fetch", async (input: string, options: RequestInit) => {
    requests.push({ url: new URL(input), options })
    const response = responses.shift()
    if (!response) throw new Error("Неожиданный запрос")
    return response
  })
  return requests
}

test("Без отдельного разрешения доступны только имена из Apple", async t => {
  const requests = mockCatalogs(t, [])
  assert.deepEqual(enabledCatalogs(), ["apple"])
  await assert.rejects(searchArtists("yandex", "Группа"))
  await assert.rejects(searchArtists("spotify", "Группа"))
  await assert.rejects(searchArtists("apple", " "))
  await assert.rejects(searchArtists("apple", "а".repeat(91)))
  process.env.ARTIST_CHECK_SPOTIFY_APPROVED = "true"
  process.env.SPOTIFY_CLIENT_SECRET = " "
  assert.deepEqual(enabledCatalogs(), ["apple"])
  await assert.rejects(searchArtists("spotify", "Группа"))
  assert.equal(requests.length, 0)
})

test("Apple передаёт имя одним параметром, убирает дубли и строит ссылку из ID", async t => {
  const artist = { artistId: 123, artistName: " Дуэт ", artistLinkUrl: "https://example.com", extra: true }
  const requests = mockCatalogs(t, [
    Response.json({ resultCount: 2, results: [artist, artist] }),
    Response.json({ resultCount: 0, results: [] }),
    Response.json({ resultCount: 50, results: Array.from({ length: 50 }, (_, i) => ({ ...artist, artistId: i + 1 })) }),
  ])
  const term = "Дуэт & Music?country=US"
  assert.deepEqual(await searchArtists("apple", term), {
    profiles: [{ id: "123", name: "Дуэт", url: "https://music.apple.com/ru/artist/123" }], truncated: false,
  })
  const { url, options } = requests[0]
  assert.equal(url.origin, "https://itunes.apple.com")
  assert.equal(url.searchParams.get("term"), term)
  assert.equal(url.searchParams.get("country"), "RU")
  assert.equal(url.searchParams.get("entity"), "musicArtist")
  assert.equal(url.searchParams.get("attribute"), "artistTerm")
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(options.redirect, "error")
  assert.deepEqual(await searchArtists("apple", "Другое"), { profiles: [], truncated: false })
  assert.equal((await searchArtists("apple", term)).truncated, true)
})

test("Яндекс возвращает только артистов и сообщает о следующей странице", async t => {
  const requests = mockCatalogs(t, [
    Response.json({ result: { artists: { total: 40, results: [{ name: "Артист", id: "123" }] } } }),
    Response.json({ result: { albums: { total: 0, results: [] } } }),
  ])
  process.env.ARTIST_CHECK_YANDEX_APPROVED = "true"
  assert.deepEqual(await searchArtists("yandex", "Артист"), {
    profiles: [{ id: "123", name: "Артист", url: "https://music.yandex.ru/artist/123" }], truncated: true,
  })
  assert.equal(requests[0].url.searchParams.get("type"), "artist")
  assert.equal(requests[0].url.searchParams.get("text"), "Артист")
  await assert.rejects(searchArtists("yandex", "Артист"))
})

test("Spotify проверяет авторизацию и запрашивает только исполнителей", async t => {
  const id = "abcd1234A"
  const requests = mockCatalogs(t, [
    new Response(null, { status: 401 }),
    Response.json({ access_token: "mock-token", expires_in: 30 }),
    Response.json({ artists: { total: 1, items: [{ id, name: "Имя", external_urls: { spotify: "https://example.com" } }] } }),
  ])
  process.env.ARTIST_CHECK_SPOTIFY_APPROVED = "true"
  await assert.rejects(searchArtists("spotify", "Имя"))
  assert.deepEqual(await searchArtists("spotify", "Имя"), {
    profiles: [{ id, name: "Имя", url: "https://open.spotify.com/artist/" + id }], truncated: false,
  })
  assert.equal(requests.length, 3)
  assert.equal(requests[0].url.origin, "https://accounts.spotify.com")
  const { url, options } = requests[2]
  assert.equal(url.origin, "https://api.spotify.com")
  assert.equal(url.searchParams.get("type"), "artist")
  assert.equal(url.searchParams.get("market"), "US")
  assert.equal(new Headers(options.headers).get("authorization"), "Bearer mock-token")
})

test("Ошибки сети, лимиты и повреждённые записи не превращаются в отсутствие совпадений", async t => {
  const responses = [
    new Response("Недоступно", { status: 429 }),
    new Response("Ошибка", { status: 500 }),
    new Response("Не JSON"),
    Response.json({ errorMessage: "blocked", resultCount: 0, results: [] }),
    Response.json({ resultCount: 1, results: [] }),
    Response.json({ resultCount: 1, results: [{ artistId: "../other", artistName: "Имя" }] }),
    Response.json({ resultCount: 1, results: [{ artistId: 123, artistName: "" }] }),
  ]
  const count = responses.length
  mockCatalogs(t, responses)
  for (let i = 0; i <= count; i++) await assert.rejects(searchArtists("apple", "Имя"))
})
