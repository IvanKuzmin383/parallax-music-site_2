import assert from "node:assert/strict"
import test from "node:test"
import { catalogUrl, EMPTY_LIBRARY, EMPTY_PAGE, loadCatalogPage, loadReleaseLibrary } from "./release-library"

const owner = "artist@example.test"
const signal = new AbortController().signal

test("Гость не запрашивает релизы, альбомы и треки", async () => {
  const never = async () => { throw new Error("Запрос без сессии") }
  assert.equal(await loadReleaseLibrary("", signal, never), EMPTY_LIBRARY)
  assert.equal(await loadCatalogPage("", catalogUrl({}), signal, never), EMPTY_PAGE)
})

test("Шапка загружает только проекты, редактор получает и черновые треки по запросу", async () => {
  const urls: string[] = []
  const request: typeof fetch = async (input, init) => {
    assert.equal(init?.credentials, "include")
    assert.equal(init?.cache, "no-store")
    assert.equal(init?.signal, signal)
    urls.push(String(input))
    return Response.json(input === "/api/cabinet/tracks"
      ? { tracks: [{ userId: owner.toUpperCase(), id: "1", status: "draft" }] }
      : { ...EMPTY_PAGE, owner: owner.toUpperCase(), catalogTotal: 153 })
  }
  assert.equal((await loadReleaseLibrary(owner, signal, request)).catalogTotal, 153)
  assert.deepEqual(urls, ["/api/cabinet/releases?view=projects"])
  urls.length = 0
  const result = await loadReleaseLibrary(owner, signal, request, { tracks: true, index: true })
  assert.deepEqual(urls.sort(), ["/api/cabinet/releases?view=index", "/api/cabinet/tracks"])
  assert.equal(result.tracks.length, 1)
  assert.deepEqual(result.releases, [])
  urls.length = 0
  const url = catalogUrl({ query: " %/? ", page: 4, artists: ["Мой &", "100%"], filter: "draft", sort: "title" })
  await loadCatalogPage(owner, url, signal, request)
  assert.deepEqual(urls, [url])
  const params = new URL(url, "https://example.invalid").searchParams
  assert.deepEqual(params.getAll("artist"), ["Мой &", "100%"])
  assert.equal(params.get("q"), "%/?")
  assert.equal(params.get("page"), "4")
  assert.equal(params.get("status"), "draft")
  assert.equal(params.get("sort"), "title")
})

test("Каталог отклоняет ошибку сервера, смену владельца и запоздалый ответ", async () => {
  const controller = new AbortController()
  await assert.rejects(loadReleaseLibrary(owner, signal, async () => new Response(null, { status: 500 })))
  const otherOwner = async () => Response.json({ ...EMPTY_PAGE, owner: "other@example.test" })
  await assert.rejects(loadReleaseLibrary(owner, signal, otherOwner), /сессии/)
  await assert.rejects(loadCatalogPage(owner, catalogUrl({}), signal, otherOwner), /сессии/)
  await assert.rejects(loadReleaseLibrary(owner, signal, async () =>
    Response.json({ ...EMPTY_PAGE, owner, tracks: [{ userId: "other@example.test" }] }),
  { tracks: true }), /сессии/)
  const pending = loadCatalogPage(owner, catalogUrl({}), controller.signal, async () =>
    Response.json({ ...EMPTY_PAGE, owner })
  )
  controller.abort()
  await assert.rejects(pending, { name: "AbortError" })
})
