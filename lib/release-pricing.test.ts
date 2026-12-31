import test from "node:test"
import assert from "node:assert/strict"
import { quoteRelease, releaseDateError, type ReleasePricingContext } from "./release-pricing"
import { readCharge } from "./release-pricing-server"

const original = { releaseDate: "2027-01-18", addons: {} }
const context: ReleasePricingContext = {
  today: "2027-01-08", prices: { ai_mastering: 420.25, lyrics_sync: 420.25 },
  coverage: { date: original.releaseDate, dateRub: 500, items: [{ type: "ai_mastering", quantity: 1 }], totalRub: 700 },
}

test("стоимость 18 января меняется с 500 до 1000, но для ранее согласованного дня доплаты нет", () => {
  const initial = { today: "2027-01-05", prices: {}, coverage: null }
  assert.equal(quoteRelease(original, initial).dateRub, 500)
  assert.equal(quoteRelease(original, { ...initial, today: context.today }).dateRub, 1000)
  assert.equal(quoteRelease(original, context).amountRub, 0)
  assert.equal(quoteRelease({ ...original, releaseDate: "2027-01-15" }, context).amountRub, 500)
  assert.equal(quoteRelease({ ...original, releaseDate: "2027-01-25" }, context).amountRub, 0)
  const tomorrow = new Date(2027, 0, 17)
  assert.equal(releaseDateError(original.releaseDate, tomorrow, true, false), null)
  assert.ok(releaseDateError(original.releaseDate, tomorrow, false, false))
  assert.ok(releaseDateError(original.releaseDate, new Date(2027, 0, 19), true, false))
})

test("прайс применяется только к дополнительным единицам, замена на другую услугу считается отдельно", () => {
  const ask = (tracksCount: number) => quoteRelease({ ...original, addons: {
    aiMastering: { enabled: true, tracksCount },
  } }, context)
  assert.equal(ask(1).amountRub, 0)
  assert.equal(ask(2).amountRub, 420.25)
  assert.equal(ask(1.5).valid, false)
  assert.equal(quoteRelease({ ...original, addons: { lyricsSync: { enabled: true, tracksCount: 1 } } }, context).amountRub, 420.25)
})

test("старый платёж разбирается на дату оплаты без пересчёта по новому прайсу", () => {
  const order = {
    id: "old", status: "paid", total_amount: "700.00", incomplete: false, created_at: "2027-01-05T05:30:00Z",
    upload_addon_bundle_payload_json: JSON.stringify({ ...original, addons: { aiMastering: { enabled: true, tracksCount: 1 } } }),
  }
  assert.deepEqual(readCharge(order), context.coverage)
  assert.equal(readCharge({ ...order, upload_addon_bundle_payload_json: "{}" }), null)
  assert.equal(readCharge({ ...order, upload_addon_bundle_payload_json: JSON.stringify({
    ...original, releaseCharge: { dateRub: 500, amountRub: 500 },
  }) }), null)
})
