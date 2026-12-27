import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import sharp from "sharp"
import legacyCovers from "../assets/blog-covers/index.json"
import { locateBlogCover, readBlogCoverInfo } from "./blog-covers"
import { coverDimensions, publicCover } from "../app/blog/components/public-cover"

test("архив обложек сохраняет 14 прежних адресов и отдаёт приоритет текущему файлу CMS", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "blog-legacy-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const names = Object.values(legacyCovers).flatMap(({ card, hero }) => [card, hero])
  assert.equal(new Set(names).size, 14)
  for (const name of names) {
    const cover = await locateBlogCover(name, dir)
    assert.ok(cover?.archived)
    assert.equal(cover.contentType, "image/png")
    assert.ok(cover.width > 1000)
  }
  const name = names[0]
  assert.equal(await locateBlogCover("../" + name, dir), null)
  assert.equal(await locateBlogCover("missing.png", dir), null)
  const file = path.join(dir, name)
  await writeFile(file, "bad header")
  assert.equal(await locateBlogCover(name, dir), null)
  await writeFile(file, await sharp({ create: { width: 60, height: 40, channels: 3, background: "black" } }).png().toBuffer())
  const restored = await locateBlogCover(name, dir)
  assert.ok(restored && !restored.archived)
  assert.equal(restored.width, 60)
})

test("формат и размер обложки берутся из файла, даже если расширение другое", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "blog-cover-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, "original.jpg")
  const input = sharp({ create: { width: 64, height: 36, channels: 3, background: "black" } })
  await writeFile(file, await input.png().toBuffer())
  assert.deepEqual(await readBlogCoverInfo(file), { width: 64, height: 36, contentType: "image/png" })
  await writeFile(file, await input.jpeg().toBuffer())
  assert.equal((await readBlogCoverInfo(file))?.contentType, "image/jpeg")
})

test("блог оставляет доступную обложку выше запасного фона и не выдумывает размеры внешней картинки", async () => {
  const missing = "/api/blog-covers/absent-test-20261227.png"
  const local = "/blog/track_transfer.png"
  const remote = "https://example.invalid/hero.png"
  assert.equal(await publicCover("post", missing, local), local)
  assert.equal(await publicCover("post", remote, local), remote)
  assert.equal(await coverDimensions(remote), undefined)
  assert.equal(await coverDimensions(missing), undefined)
  assert.equal(await coverDimensions("/blog/../track_transfer.png"), undefined)
  const fallback = await publicCover("post", missing)
  assert.ok(fallback.startsWith("/marketing/home-atmospheric/"))
  const dimensions = await coverDimensions(fallback)
  assert.ok(dimensions && dimensions.width > dimensions.height)
})
