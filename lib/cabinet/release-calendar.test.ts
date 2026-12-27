import assert from "node:assert/strict"
import test from "node:test"
import { getReleaseDateTier, getReleaseDateTierPriceRub } from "@/lib/release-date-tiers"
import { getReleaseCalendarView } from "./release-calendar"

const today = new Date(2026, 11, 27)

test("открытие календаря не выбирает ближайший платный день", () => {
  const view = getReleaseCalendarView(undefined, new Set(), today)
  assert.equal(getReleaseDateTierPriceRub(new Date(2026, 11, 30), today), 1000)
  assert.deepEqual(view.defaultMonth, new Date(2026, 11, 1))
  assert.equal(view.selected, undefined)
})

test("если декабрь занят, открывается январь без выбора даты", () => {
  const occupied = new Set(["2026-12-30", "2026-12-31"])
  const view = getReleaseCalendarView(undefined, occupied, today)
  assert.deepEqual(view.defaultMonth, new Date(2027, 0, 1))
  assert.equal(view.selected, undefined)
  assert.equal(getReleaseCalendarView(view.selected, occupied, today).selected, undefined)
})

test("просмотр другого месяца и повторное открытие сохраняют явно выбранный день и тариф", () => {
  for (const [date, tier] of [
    [new Date(2026, 11, 30), "accelerated"],
    [new Date(2027, 0, 6), "fast"],
    [new Date(2027, 1, 26), "standard"],
  ] as const) {
    const initialTime = date.getTime()
    const view = getReleaseCalendarView(date, new Set(), today)
    view.defaultMonth.setMonth(view.defaultMonth.getMonth() + 1)
    const reopened = getReleaseCalendarView(view.selected, new Set(), today)
    assert.equal(reopened.selected?.getTime(), initialTime)
    assert.ok(reopened.selected)
    assert.equal(getReleaseDateTier(reopened.selected, today), tier)
    assert.equal(reopened.defaultMonth.getMonth(), date.getMonth())
  }
})
