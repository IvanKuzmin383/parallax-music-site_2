import assert from "node:assert/strict"
import test from "node:test"
import { cronNames, type Snapshot } from "./snapshot"
import {
  acknowledge, defaultIntervals, initialState, needsDeepCheck, observe, pendingMessage, type Observation,
} from "./watch"

const now = Date.UTC(2026, 11, 27, 10)
const create = () => initialState("https://example.invalid", now)
const normal = (changes: Partial<Snapshot> = {}): Observation => ({
  status: 200, retryAfter: false, deep: true,
  snapshot: {
    version: 1, at: now, maintenance: false, database: true,
    disks: [{ kind: "app", freeBytes: 1200, freePercent: 15, inodesPercent: 15 }],
    crons: cronNames.map(name => ({
      name, lastRun: new Date(now).toISOString(), lastSuccess: new Date(now).toISOString(), failed: false,
    })),
    notifications: { failed: 0, forms: 0, delayed: 0, ready: 0 },
    payments: { failed: 0, pending: 0, unfulfilled: 0 },
    cleanupReview: 0, ...changes,
  },
})

test("предупреждаем об отсутствии переносов один раз и подтверждаем обновление календаря", () => {
  const state = create()
  const missing = normal({ missingAutopayCalendarYear: 2028 })
  observe(state, missing, now)
  assert.match(pendingMessage(state, now)!, /Календарь автоплатежей.*2028/)
  acknowledge(state)
  observe(state, missing, now)
  observe(state, normal(), now)
  assert.equal(pendingMessage(state, now), null)
  observe(state, normal({ missingAutopayCalendarYear: null }), now)
  assert.match(pendingMessage(state, now)!, /В норме.*Календарь автоплатежей/)
  acknowledge(state)
  assert.deepEqual(state.issues, {})
})

test("полное отключение сервера, одиночный сбой и штатные техработы", () => {
  const state = create()
  const down = { ...normal(), status: 0, snapshot: null }
  observe(state, down, now)
  assert.equal(pendingMessage(state, now), null)
  const maintenance = { ...normal({ maintenance: true }), status: 503, retryAfter: true }
  observe(state, maintenance, now)
  assert.deepEqual(state.issues, {})
  observe(state, down, now)
  assert.equal(pendingMessage(state, now), null)
  observe(state, down, now)
  assert.deepEqual(Object.keys(state.issues), ["site"])
  assert.match(pendingMessage(state, now)!, /Тревога/)
  acknowledge(state)
  observe(state, { ...normal(), status: 503, retryAfter: true }, now)
  assert.equal(pendingMessage(state, now), null)
  observe(state, { ...maintenance, retryAfter: false }, now)
  assert.equal(pendingMessage(state, now), null)
  observe(state, maintenance, now)
  assert.match(pendingMessage(state, now)!, /В норме/)
  acknowledge(state)
  assert.deepEqual(state.issues, {})
})

test("не теряет платежи при быстрых проверках, недоступности БД и частичном отказе", () => {
  const state = create()
  assert.equal(needsDeepCheck(state, now), true)
  observe(state, normal({ payments: { failed: 2, pending: 1, unfulfilled: 1 } }), now)
  assert.equal(needsDeepCheck(state, now + 299999), false)
  assert.equal(needsDeepCheck(state, now + 300000), true)
  assert.deepEqual(Object.keys(state.issues), ["pending", "unfulfilled"])
  acknowledge(state)
  for (const sample of [
    { ...normal(), deep: false },
    { ...normal(), snapshot: null },
    normal({ database: false }),
  ]) {
    observe(state, sample, now)
    assert.equal(pendingMessage(state, now), null)
  }
  observe(state, normal({ database: false }), now)
  assert.match(pendingMessage(state, now)!, /БД/)
  assert.doesNotMatch(pendingMessage(state, now)!, /В норме/)
  acknowledge(state)
  observe(state, normal({ payments: null }), now)
  assert.match(pendingMessage(state, now)!, /В норме.+БД/)
  acknowledge(state)
  assert.ok(state.issues.unfulfilled?.sent)
  observe(state, normal({ payments: { failed: 3, pending: 0, unfulfilled: 0 } }), now)
  const summary = pendingMessage(state, now)!
  assert.match(summary, /Тревога.+15 мин/)
  assert.equal(summary.match(/В норме/g)?.length, 2)
  acknowledge(state)
  assert.deepEqual(Object.keys(state.issues), ["paymentErrors"])
})

for (const name of ["notifications", "ai-mastering-cleanup", "upload-drafts-cleanup", "kyc-cleanup"] as const) {
  test(`Контроль ${name} - ожидание, один сигнал и восстановление`, () => {
    const state = create()
    const deadline = now + 2 * defaultIntervals[name] * 60_000
    const timestamp = new Date(deadline).toISOString()
    const rows = cronNames.map(other => ({
      name: other, lastRun: timestamp, lastSuccess: timestamp, failed: false,
    }))
    const missing = normal({ crons: rows.filter(row => row.name !== name) })
    observe(state, missing, deadline - 1)
    assert.equal(pendingMessage(state, deadline - 1), null)
    observe(state, missing, deadline)
    assert.deepEqual(Object.keys(state.issues), [name])
    assert.match(pendingMessage(state, deadline)!, /пропущены два интервала/)
    acknowledge(state)
    observe(state, missing, deadline + 1000)
    assert.equal(pendingMessage(state, deadline + 1000), null)
    observe(state, normal({ crons: rows }), deadline + 2000)
    assert.match(pendingMessage(state, deadline + 2000)!, /В норме/)
    acknowledge(state)
    assert.deepEqual(state.issues, {})
  })
}

test("пропуск двух интервалов с первого наблюдения и ошибка задачи без задержки", () => {
  const state = create()
  observe(state, normal({ crons: [] }), now + 119999)
  assert.deepEqual(state.issues, {})
  observe(state, normal({ crons: [] }), now + 120000)
  assert.deepEqual(Object.keys(state.issues), ["notifications"])
  const override = { ...defaultIntervals, notifications: 5 }
  observe(state, normal(), now + 120000, override)
  assert.match(pendingMessage(state, now)!, /уже завершился/)
  acknowledge(state)
  const sample = normal()
  sample.snapshot!.crons![1].failed = true
  observe(state, sample, now, override)
  assert.match(pendingMessage(state, now)!, /ошибка запуска/)
  acknowledge(state)
  observe(state, normal({ crons: null }), now)
  assert.equal(pendingMessage(state, now), null)
  observe(state, normal({ crons: null }), now)
  assert.ok(state.issues.cronRead?.open)
})

test("диск, очередь и ручная сверка, отсутствие данных не означает освобождение места", () => {
  const state = create()
  observe(state, normal(), now)
  assert.deepEqual(state.issues, {})
  observe(state, normal(), now, defaultIntervals, 1201)
  assert.ok(state.issues.disk?.open)
  acknowledge(state)
  observe(state, normal({ disks: null }), now)
  assert.equal(pendingMessage(state, now), null)
  for (const [freePercent, inodesPercent] of [[15, 14], [14, 15]]) {
    observe(state, normal({ disks: [{ kind: "uploads", freeBytes: 100, freePercent, inodesPercent }] }), now)
    assert.equal(pendingMessage(state, now), null)
  }
  observe(state, normal({ notifications: { failed: 2, forms: 1, delayed: 5, ready: 5 }, cleanupReview: 3 }), now)
  const text = pendingMessage(state, now)!
  assert.equal(text.match(/Тревога/g)?.length, 4)
  assert.equal(text.match(/В норме/g)?.length, 1)
  acknowledge(state)
  assert.equal(pendingMessage(state, now), null)
})

test("рост очереди сверх объёма одного запуска и её разгрузка", () => {
  const state = create()
  function size(ready: number) {
    observe(state, normal({ notifications: { ready, failed: 0, forms: 0, delayed: 0 } }), now)
    return pendingMessage(state, now)
  }
  for (const n of [0, 100, 50, 60]) assert.equal(size(n), null)
  assert.match(size(70)!, /Тревога.+70/)
  acknowledge(state)
  assert.equal(size(65), null)
  assert.match(size(48)!, /В норме/)
})

test("только подтверждённое отключение на стейдже исключает автосписание из расписания", () => {
  const later = now + 3 * 86400000
  for (const [origin, flag, skip] of [
    ["https://radioy.ru", true, true], ["https://radioy.ru", undefined, false],
    ["https://example.invalid", true, false],
  ] as const) {
    const state = initialState(origin, now)
    observe(state, normal({ stageBillingOff: flag, crons: [], missingAutopayCalendarYear: 2028,
      workQueues: { stalledTracks: 2, overdueDrafts: 1 } }), later)
    assert.equal(Boolean(state.issues["subscription-billing"]), !skip)
    assert.equal(Boolean(state.issues.autopayCalendar), !skip)
    assert.ok(state.issues.notifications)
    assert.ok(state.issues.stuckGeneration)
  }
})
