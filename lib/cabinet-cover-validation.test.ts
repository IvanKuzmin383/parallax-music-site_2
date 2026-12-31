import assert from "node:assert/strict"
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import sharp from "sharp"
import {
  MAX_CABINET_COVER_BYTES,
  validateCabinetCoverImage,
  validateCabinetCoverImageFromFilePath,
} from "./cabinet-cover-validation"

function cover(width = 3000) {
  return sharp({ create: { width, height: 3000, channels: 3, background: "#314156" } })
}

test("Обложка из памяти и с диска проходит одну и ту же проверку", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "cabinet-cover-"))
  const path = join(dir, "upload")
  t.after(async () => {
    await unlink(path)
    await rmdir(dir)
  })

  async function check(buffer: Buffer, ext: string, expected: RegExp | null) {
    await writeFile(path, buffer)
    const result = validateCabinetCoverImage(buffer, ext)
    assert.equal(await validateCabinetCoverImageFromFilePath(path, ext, buffer.length), result)
    if (expected) assert.match(result ?? "", expected)
    else assert.equal(result, null)
  }

  await check(await cover().jpeg().toBuffer(), "jpg", null)
  await check(await cover().png().toBuffer(), "png", null)
  await check(await cover(2999).jpeg().toBuffer(), "jpeg", /3000×3000/)
  await check(await cover().webp().toBuffer(), "png", /JPEG.*PNG/)
  await check(Buffer.from([0xff, 0xd8, 0xff]), "jpg", /JPEG.*PNG/)
  await check(Buffer.alloc(0), "png", /JPEG.*PNG/)
  assert.match(await validateCabinetCoverImageFromFilePath(path, "jpg", MAX_CABINET_COVER_BYTES + 1) ?? "", /20 MB/)
})
