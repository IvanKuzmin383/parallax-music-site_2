import assert from "node:assert/strict"
import test from "node:test"
import type { PoolClient } from "pg"
import { acceptsCurrentOffer, currentOffer, recordLicenseAcceptanceForTrack } from "./legal-acceptance"
import { quoteRelease, type ReleasePricingContext } from "./release-pricing"
import { getUnownedTrackFileCandidates } from "./tracks"

test("удаление WAV не затрагивает обложку альбома или релиза без albumId", () => {
  const files = { audio_path: "take.wav", cover_path: "cover.png", album_id: null, release_id: null }
  assert.deepEqual(getUnownedTrackFileCandidates({ ...files, release_id: "draft" }), ["take.wav"])
  assert.deepEqual(getUnownedTrackFileCandidates({ ...files, album_id: "album" }), ["take.wav"])
  assert.deepEqual(getUnownedTrackFileCandidates(files), ["take.wav", "cover.png"])
  assert.deepEqual(getUnownedTrackFileCandidates({ ...files, cover_path: "" }), ["take.wav"])
})

test("отправка требует явного согласия с показанной редакцией", () => {
  const { hash } = currentOffer()
  assert.equal(acceptsCurrentOffer(true, hash), true)
  for (const consent of [undefined, false, 1, "true"]) {
    assert.equal(acceptsCurrentOffer(consent, hash), false)
  }
  assert.equal(acceptsCurrentOffer(true, "outdated"), false)
  assert.equal(acceptsCurrentOffer(true, null), false)
})

test("историческое событие не поглощает явный акцепт, повтор использует тот же ключ", async () => {
  const keys = new Set<string>()
  const client = {
    query: async (sql: string, values: unknown[]) => {
      if (sql.includes("FROM legal_document_versions")) return { rows: [{ id: "v1" }] }
      assert.match(sql, /INSERT INTO legal_acceptance_events/)
      assert.match(sql, /ON CONFLICT \(resource_type, resource_id, event_type\) DO NOTHING/)
      keys.add(JSON.stringify([values[4], values[5], values[3]]))
      return { rowCount: 1 }
    },
  } as unknown as PoolClient
  const event = {
    userEmail: "artist@example.invalid", trackId: "track",
    occurredAtIso: "2026-01-01T00:00:00Z", clientIp: null, userAgent: null,
  }
  await recordLicenseAcceptanceForTrack(client, { ...event, backfilled: true })
  const explicit = { ...event, acceptedOfferHash: currentOffer().hash }
  await recordLicenseAcceptanceForTrack(client, explicit)
  await recordLicenseAcceptanceForTrack(client, explicit)
  await assert.rejects(recordLicenseAcceptanceForTrack(client, { ...event, acceptedOfferHash: "old" }))
  assert.equal(keys.size, 2)
})

test("при повторе нельзя заменить одну оплаченную услугу другой по той же цене", () => {
  const request = { requestAiCover: true, addons: {} }
  const context: ReleasePricingContext = {
    today: "2027-01-08", prices: { track_cover: 500, ai_mastering: 500 },
    coverage: { items: [{ type: "track_cover", quantity: 1 }], date: null, dateRub: 0, totalRub: 500 },
  }
  assert.equal(quoteRelease(request, context).amountRub, 0)
  assert.equal(quoteRelease({
    addons: { aiMastering: { enabled: true, tracksCount: 1 } },
  }, context).amountRub, 500)
  assert.equal(quoteRelease(request, { ...context, coverage: null }).amountRub, 500)
})
