import assert from "node:assert/strict"
import { test } from "node:test"
import { dashboardPeriod, loadDashboardSeries } from "./dashboard-series"

const today = new Date(2027, 0, 4, 12)

test("Главная кабинета суммирует платформы по дням и сравнивает равные периоды без сегодняшнего дня", async () => {
  const data = [
    { dailyStats: [
      { date: "2026-10-05", totalPlays: 30 },
      { date: "2026-12-04", totalPlays: 20 },
      { date: "2026-12-27", totalPlays: 10 },
      { date: "2027-01-03", totalPlays: 4 },
      { date: "2027-01-04", totalPlays: 1000 },
    ] },
    { dailyStats: [{ date: "2027-01-03", totalPlays: 11 }] },
  ]
  const series = await loadDashboardSeries(undefined, new AbortController().signal, async (url) => {
    assert.equal(url, "/api/cabinet/music-stats/batch?platforms=")
    return Response.json({ chart: data })
  }, today)
  assert.equal(series.length, 180)
  assert.deepEqual(series.at(-2), { date: "2027-01-02", plays: 0 })
  assert.deepEqual(series.at(-1), { date: "2027-01-03", plays: 15 })
  assert.equal(dashboardPeriod(series, 7).change, 0.5)
  assert.equal(dashboardPeriod(series, 30).total, 25)
  assert.equal(dashboardPeriod(series, 30).change, 0.25)
  assert.equal(dashboardPeriod(series, 90).total, 45)
  assert.equal(dashboardPeriod(series, 90).change, 0.5)
})

test("Проект без треков не запрашивает статистику всего кабинета и не показывает фиктивный процент", async () => {
  const series = await loadDashboardSeries([], new AbortController().signal, async () => assert.fail("Лишний запрос"))
  const week = dashboardPeriod(series, 7)
  assert.equal(week.total, 0)
  assert.equal(week.change, null)
  assert.equal(week.chartData.length, 7)
})

test("При большом каталоге учитываем каждый трек один раз, ошибку сервера не подменяем нулём", async () => {
  const ids = Array.from({ length: 235 }, (_, i) => "track-" + i)
  const seen: string[] = []
  const signal = new AbortController().signal
  const series = await loadDashboardSeries([...ids, ids[0]], signal, async (url) => {
    const batch = new URL(String(url), "https://example.org").searchParams.getAll("trackId")
    assert.ok(batch.length > 0 && batch.length <= 100)
    seen.push(...batch)
    return Response.json({ chart: [{ dailyStats: [{ date: "2026-12-31", totalPlays: batch.length }] }] })
  }, today)
  assert.deepEqual(seen, ids)
  assert.equal(dashboardPeriod(series, 7).total, ids.length)
  await assert.rejects(loadDashboardSeries(ids, signal, async () => new Response(null, { status: 503 })))
})
