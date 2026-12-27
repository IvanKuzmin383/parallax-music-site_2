import test from "node:test"
import assert from "node:assert/strict"
import {
  changedAlbumPlatformLinks,
  mergePartialPlatformLinks,
  PLATFORM_LINK_KEYS,
  sharedAlbumPlatformLinks,
} from "./smartlink-platforms"

test("album link patches preserve omitted platforms and clear only explicit blanks", () => {
  const all = Object.fromEntries(PLATFORM_LINK_KEYS.map((key) => [key, `https://example.test/${key}`]))
  const original = mergePartialPlatformLinks(undefined, all)
  assert.deepEqual(original, all)
  for (const key of PLATFORM_LINK_KEYS) {
    const updated = mergePartialPlatformLinks(original, { [key]: "https://example.test/new" })
    assert.deepEqual(updated, { ...all, [key]: "https://example.test/new" })
    const cleared = mergePartialPlatformLinks(updated, { [key]: "" })
    const expected = { ...all }
    delete expected[key]
    assert.deepEqual(cleared, expected)
  }
  assert.deepEqual(original, all)
})

test("editing one album field leaves track-specific links alone until explicitly cleared", () => {
  const common = "https://example.test/album"
  const first = { tidal: "https://example.test/one", wink: common, other: common }
  const second = { tidal: "https://example.test/two", wink: common }
  const shared = sharedAlbumPlatformLinks([{ platformLinks: first }, { platformLinks: second }])
  assert.equal(shared.tidal, undefined)
  assert.equal(shared.other, undefined)
  assert.equal(shared.wink, common)
  assert.equal(shared.spotify, "")
  assert.deepEqual(changedAlbumPlatformLinks(shared, shared), {})
  const patch = changedAlbumPlatformLinks(shared, { ...shared, wink: "", amazonMusic: common })
  assert.deepEqual(patch, { wink: "", amazonMusic: common })
  for (const current of [first, second]) {
    const next = mergePartialPlatformLinks(current, patch)
    assert.equal(next.tidal, current.tidal)
    assert.equal(next.wink, undefined)
    assert.equal(next.amazonMusic, common)
  }
  assert.deepEqual(changedAlbumPlatformLinks(shared, { tidal: "" }), { tidal: "" })
  assert.deepEqual(changedAlbumPlatformLinks(shared, { tidal: undefined }), {})
})
