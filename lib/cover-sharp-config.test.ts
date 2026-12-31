import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { join } from "node:path"
import test from "node:test"
import type sharp from "sharp"

test("Next.js и кабинет используют один sharp для миниатюр обложек", async () => {
  const appRequire = createRequire(join(process.cwd(), "package.json"))
  const nextRequire = createRequire(appRequire.resolve("next/package.json"))
  // Разные копии libvips в одном процессе ломали обработку обложек на Windows.
  const nextSharp: typeof sharp = nextRequire("sharp")
  const appSharp: typeof sharp = appRequire("sharp")
  assert.equal(appRequire.resolve("sharp"), nextRequire.resolve("sharp"))

  const original = await nextSharp({
    create: { width: 64, height: 64, channels: 4, background: "#d34c51" },
  }).png().toBuffer()
  const preview = await appSharp(original).rotate().resize(32).webp().toBuffer()
  const { width, height, format } = await nextSharp(preview).metadata()
  assert.deepEqual([width, height, format], [32, 32, "webp"])
})
