import test from "node:test"
import assert from "node:assert/strict"
import ru from "../messages/ru.json"
import en from "../messages/en.json"
import { calculateTotalAmount, getMaxPeriods, isPlanId, PLAN_IDS, PLAN_PRICES } from "./plan-pricing"
import { isValidFixPackTracksCount } from "./fix-pack-pricing"

const expected = {
  start: { month: 390, year: 3480 },
  medium: { month: 549, year: 4680 },
  pro: { month: 849, year: 7080 },
  label: { month: 2999, year: 23988 },
}

for (const [locale, { pricing }] of Object.entries({ ru, en })) {
  test(`${locale}: each public plan uses the checkout price for all billing periods`, () => {
    assert.deepEqual(pricing.plans.map((plan) => plan.id), PLAN_IDS)
    for (const plan of pricing.plans) {
      const { id } = plan
      assert.ok(isPlanId(id))
      assert.equal("priceMonth" in plan || "priceYear" in plan || "priceYearMonthly" in plan, false)
      assert.equal(PLAN_PRICES[id].priceMonth, expected[id].month)
      assert.equal(PLAN_PRICES[id].priceYearMonthly * 12, expected[id].year)
      for (const period of ["month", "year"] as const) {
        for (let count = 1; count <= getMaxPeriods(period); count++) {
          assert.equal(calculateTotalAmount(id, period, count), expected[id][period] * count)
        }
      }
    }
  })

  test(`${locale}: price examples use calculated amounts and valid Fix tiers`, () => {
    const { single, monthly, separate } = pricing.examples
    const placeholders = (copy: string) => copy.match(/\{\w+\}/g)?.sort()
    assert.deepEqual(placeholders(pricing.yearTotal), ["{amount}"])
    assert.deepEqual(placeholders(single), ["{fix}"])
    assert.deepEqual(placeholders(monthly), ["{fix}", "{start}"])
    assert.deepEqual(placeholders(separate), ["{fix}", "{start}", "{twoMonths}"])
    assert.deepEqual(pricing.fixTiers.map((tier) => tier.defaultTracks), [1, 6, 11])
    for (const tier of pricing.fixTiers) assert.ok(isValidFixPackTracksCount(tier.defaultTracks))
  })
}

test("Fix checkout only accepts whole track counts within its limits", () => {
  for (const count of [NaN, 0, 1.5, 51]) assert.equal(isValidFixPackTracksCount(count), false)
  for (const count of [1, 5, 6, 10, 11, 50]) assert.equal(isValidFixPackTracksCount(count), true)
})
