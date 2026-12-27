import assert from "node:assert/strict"
import test from "node:test"
import { EMPTY_LIBRARY, loadReleaseLibrary } from "./release-library"

const owner = "artist@example.test"

test("Гость не запрашивает релизы, альбомы и треки", async () => {
  const result = await loadReleaseLibrary("", new AbortController().signal, async () => {
    throw new Error("Запрос без сессии")
  })
  assert.equal(result, EMPTY_LIBRARY)
})

test("Каталог делает один запрос на каждый список и сохраняет черновики для редактора", async () => {
  const urls: string[] = []
  const controller = new AbortController()
  const result = await loadReleaseLibrary(owner, controller.signal, async (input, init) => {
    assert.equal(init?.credentials, "include")
    assert.equal(init?.signal, controller.signal)
    const url = String(input)
    urls.push(url)
    const key = url.split("/").at(-1)!
    return Response.json({
      [key]: key === "tracks" ? [{ userId: owner.toUpperCase(), id: "1", status: "draft" }] : [],
    })
  })
  assert.deepEqual(urls.sort(), ["/api/cabinet/albums", "/api/cabinet/releases", "/api/cabinet/tracks"])
  assert.equal(result.tracks.length, 1)
  assert.deepEqual(result.releases, [])
})

test("Каталог отклоняет ошибку сервера, смену владельца и запоздалый ответ", async () => {
  const controller = new AbortController()
  await assert.rejects(loadReleaseLibrary(owner, controller.signal, async () => new Response(null, { status: 500 })))
  await assert.rejects(
    loadReleaseLibrary(owner, controller.signal, async () =>
      Response.json({ albums: [], releases: [], tracks: [{ userId: "other@example.test" }] })
    ),
    /сессии/
  )
  const pending = loadReleaseLibrary(owner, controller.signal, async () =>
    Response.json({ albums: [], tracks: [], releases: [] })
  )
  controller.abort()
  await assert.rejects(pending, { name: "AbortError" })
})
