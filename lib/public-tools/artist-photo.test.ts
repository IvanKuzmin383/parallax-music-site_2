import test from "node:test"
import assert from "node:assert/strict"
import { formats, frame, initialCrop } from "./artist-photo"
import { photoZip } from "./photo-zip"

test("default and edge focus cover all formats without distorting the source", () => {
  assert.equal(new Set(formats.map(f => f.id)).size, 12)
  for (const f of formats) {
    for (const [w, h] of [[1370, 2048], [3200, 920], [4000, 4000]]) {
      for (const v of [0, .5, 1]) {
        const c = initialCrop(f, { x: v, y: 1 - v })
        const r = frame(f, w, h, c)
        assert.ok(Math.abs(r.dx / r.dy - w / h) < 1e-8)
        assert.ok(r.x <= 1e-6 && r.y <= 1e-6)
        assert.ok(r.x + r.dx >= f.width - 1e-6 && r.y + r.dy >= f.height - 1e-6)
        const fit = frame(f, w, h, { ...c, zoom: 1, mode: "blur" })
        assert.ok(fit.x >= -1e-6 && fit.y >= -1e-6)
        assert.ok(fit.x + fit.dx <= f.width + 1e-6 && fit.y + fit.dy <= f.height + 1e-6)
      }
    }
  }
})

test("Apple exports at natural resolution or smaller and checks the crop after zoom", () => {
  const apple = formats.find(f => f.id === "apple")!
  const crop = initialCrop(apple, { x: .5, y: .5 })
  for (const side of [799, 800, 1200, 2400, 3200]) {
    const r = frame(apple, side, 4000, crop)
    assert.equal(r.width, Math.min(2400, side))
    assert.equal(r.height, r.width)
    assert.equal(r.blocked, side < 800)
  }
  assert.equal(frame(apple, 1000, 1500, { ...crop, zoom: 2 }).blocked, true)
})

test("ZIP references both entries and stores a known CRC-32", async () => {
  const blob = new Blob(["123456789"])
  const zip = await photoZip(["a.jpg", "b.jpg"].map(name => ({ name, blob })))
  const data = new DataView(await zip.arrayBuffer())
  const end = data.byteLength - 22
  assert.equal(data.getUint32(end, true), 0x06054b50)
  assert.equal(data.getUint16(end + 10, true), 2)
  const directory = data.getUint32(end + 16, true)
  for (const entry of [directory, directory + 46 + 5]) {
    assert.equal(data.getUint32(entry, true), 0x02014b50)
    const offset = data.getUint32(entry + 42, true)
    assert.equal(data.getUint32(offset, true), 0x04034b50)
    assert.equal(data.getUint32(offset + 14, true), 0xcbf43926)
  }
})
