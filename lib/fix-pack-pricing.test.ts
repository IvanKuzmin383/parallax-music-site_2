import test from "node:test"
import assert from "node:assert/strict"
import {
  calculateFixPackTotalRub,
  cheaperFixPack,
  formatFixPackTotalAmount,
  getFixPackUnitPriceRub,
  getTrackPurchaseQuote,
  MAX_FIX_PACK_ORDER,
} from "./fix-pack-pricing"

test("getFixPackUnitPriceRub tier boundaries", () => {
  assert.equal(getFixPackUnitPriceRub(1), 500)
  assert.equal(getFixPackUnitPriceRub(5), 500)
  assert.equal(getFixPackUnitPriceRub(6), 400)
  assert.equal(getFixPackUnitPriceRub(10), 400)
  assert.equal(getFixPackUnitPriceRub(11), 350)
  assert.equal(getFixPackUnitPriceRub(MAX_FIX_PACK_ORDER), 350)
})

test("calculateFixPackTotalRub examples", () => {
  assert.equal(calculateFixPackTotalRub(1), 500)
  assert.equal(calculateFixPackTotalRub(5), 2500)
  assert.equal(calculateFixPackTotalRub(6), 2400)
  assert.equal(calculateFixPackTotalRub(10), 4000)
  assert.equal(calculateFixPackTotalRub(11), 3850)
  assert.equal(calculateFixPackTotalRub(50), 17500)
})

test("only suggest a valid larger Fix pack when its total is lower", () => {
  assert.deepEqual(cheaperFixPack(5), { count: 6, total: 2400 })
  assert.deepEqual(cheaperFixPack(10), { count: 11, total: 3850 })
  for (const n of [NaN, 0, 1, 1.5, 6, 9, 11, MAX_FIX_PACK_ORDER, MAX_FIX_PACK_ORDER + 1]) {
    assert.equal(cheaperFixPack(n), null)
  }
})

test("очистка, дроби и некорректные ссылки не вызывают расчёт стоимости Fix", () => {
  for (const raw of ["", " ", "0", "-1", "1.5", "1,5", "5.0", "6x", "1e1", "+2", "51", "9".repeat(400)]) {
    assert.equal(getTrackPurchaseQuote(raw), null)
    assert.equal(getTrackPurchaseQuote(raw, 300), null)
  }
})

test("после исправления ввода сумма совпадает с сервером для всех пакетов и прежних цен", () => {
  for (let tracksCount = 1; tracksCount <= MAX_FIX_PACK_ORDER; tracksCount++) {
    const raw = String(tracksCount)
    const quote = getTrackPurchaseQuote(raw)
    assert.ok(quote)
    assert.equal(quote.tracksCount, tracksCount)
    assert.equal(quote.unitPrice, getFixPackUnitPriceRub(tracksCount))
    assert.equal(quote.total.toFixed(2), formatFixPackTotalAmount(tracksCount))
    for (const unitPrice of [300, 400]) {
      assert.deepEqual(getTrackPurchaseQuote(raw, unitPrice), { tracksCount, unitPrice, total: tracksCount * unitPrice })
    }
  }
})
