import assert from "node:assert/strict"
import test from "node:test"
import { getLatestMoscowDisableDateYmdBeforeCharge, isRussianBusinessDayMoscow, missingAutopayCalendarYear } from "./business-days-ru"
import { hasRussianCalendarTransfers } from "./russian-holidays"
import { autopayReminderWindow, subscriptionBillingAction } from "./subscription-notification-config"

const moscow = (ymd: string) => new Date(ymd + "T00:00:00+03:00")
const deadline = (ymd: string) => getLatestMoscowDisableDateYmdBeforeCharge(moscow(ymd))

test("число рабочих дней в каждом месяце сверено с производственными календарями РФ", () => {
  const monthly = [
    [2025, [17, 20, 21, 22, 18, 19, 23, 21, 22, 23, 19, 22]],
    [2026, [15, 19, 21, 22, 19, 21, 23, 21, 22, 22, 20, 22]],
    [2027, [15, 19, 22, 22, 19, 21, 22, 22, 22, 21, 20, 22]],
  ] as const
  for (const [year, expected] of monthly) {
    assert.equal(hasRussianCalendarTransfers(year), true)
    const actual = Array<number>(12).fill(0)
    for (let time = Date.UTC(year, 0, 1); time < Date.UTC(year + 1, 0, 1); time += 86_400_000) {
      const day = new Date(time)
      if (isRussianBusinessDayMoscow(day)) actual[day.getUTCMonth()]++
    }
    assert.deepEqual(actual, expected, String(year))
  }
  assert.equal(isRussianBusinessDayMoscow(moscow("2025-02-24")), true)
  assert.equal(isRussianBusinessDayMoscow(moscow("2025-11-01")), true)
  assert.equal(isRussianBusinessDayMoscow(moscow("2026-01-09")), false)
  assert.equal(isRussianBusinessDayMoscow(moscow("2027-02-20")), true)
  assert.equal(isRussianBusinessDayMoscow(moscow("2027-02-22")), false)
  assert.equal(deadline("2027-05-12"), "2027-05-06")
  assert.equal(deadline("2027-06-16"), "2027-06-10")
  assert.equal(deadline("2027-11-09"), "2027-11-02")
})

test("новогодние каникулы по Москве с 31 декабря по 10 января включительно", () => {
  assert.equal(isRussianBusinessDayMoscow(new Date("2026-12-30T20:59:59.999Z")), true)
  assert.equal(isRussianBusinessDayMoscow(new Date("2026-12-30T21:00:00Z")), false)
  for (let day = 1; day <= 11; day++) {
    const ymd = "2027-01-" + String(day).padStart(2, "0")
    assert.equal(isRussianBusinessDayMoscow(moscow(ymd)), day === 11, ymd)
    assert.equal(deadline(ymd), "2026-12-28", ymd)
  }
  assert.equal(deadline("2027-01-12"), "2026-12-29")
  assert.equal(deadline("2027-01-13"), "2026-12-30")
  assert.equal(deadline("2027-01-14"), "2027-01-11")
  const due = moscow("2027-01-07")
  assert.deepEqual(autopayReminderWindow(due), {
    disableDeadlineYmd: "2026-12-28", provisional: false,
    opensAt: moscow("2026-12-26").getTime(), closesAt: moscow("2026-12-28").getTime(),
  })
  assert.equal(subscriptionBillingAction(due, null, new Date(due.getTime() - 1)), "wait")
  assert.equal(subscriptionBillingAction(due, null, due), "charge")
  assert.equal(getLatestMoscowDisableDateYmdBeforeCharge(new Date(NaN)), null)
})

test("без очередного постановления постоянные праздники сохраняются, мониторинг предупреждает с ноября", () => {
  assert.equal(missingAutopayCalendarYear(moscow("2026-12-31")), null)
  assert.equal(missingAutopayCalendarYear(new Date("2027-10-31T20:59:59.999Z")), null)
  assert.equal(missingAutopayCalendarYear(new Date("2027-10-31T21:00:00Z")), 2028)
  assert.equal(missingAutopayCalendarYear(moscow("2028-01-01")), 2028)
  assert.equal(autopayReminderWindow(moscow("2028-01-10"))?.provisional, true)
  assert.equal(deadline("2028-01-10"), "2027-12-28")
  for (const year of [2028, 2029, 2030]) {
    for (const monthDay of ["01-01", "01-04", "01-07", "01-08", "02-23", "03-08", "05-01", "05-09", "06-12", "11-04"]) {
      assert.equal(isRussianBusinessDayMoscow(moscow(year + "-" + monthDay)), false)
    }
  }
})
