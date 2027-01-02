import { eachDayOfInterval, format, subDays } from "date-fns"
import type { MusicStatsResponse } from "@/lib/music-stats-shared"

export type DashboardDay = { date: string; plays: number }
export type DashboardPeriod = 7 | 30 | 90

// Без trackId сервер возвращает весь каталог. Пустой выбор треков даёт пустой график.
// Длинные списки делим, чтобы не превысить ограничение длины URL у прокси.
function statsQueries(ids?: string[]) {
  if (!ids) return ["platforms="]
  const unique = [...new Set(ids.filter((id) => id.trim()))]
  const queries: string[] = []
  for (let i = 0; i < unique.length; i += 100) {
    const params = new URLSearchParams({ platforms: "" })
    for (const id of unique.slice(i, i + 100)) params.append("trackId", id)
    queries.push(params.toString())
  }
  return queries
}

export async function loadDashboardSeries(
  trackIds: string[] | undefined,
  signal: AbortSignal,
  request: typeof fetch = fetch,
  today = new Date()
): Promise<DashboardDay[]> {
  const byDate = new Map<string, number>()
  for (const query of statsQueries(trackIds)) {
    const response = await request(`/api/cabinet/music-stats/batch?${query}`, { credentials: "include", signal })
    if (!response.ok) throw new Error("Не удалось загрузить статистику")
    const data = (await response.json()) as { chart: MusicStatsResponse[] }
    signal.throwIfAborted()
    for (const platform of data.chart) {
      for (const day of platform.dailyStats) {
        byDate.set(day.date, (byDate.get(day.date) ?? 0) + day.totalPlays)
      }
    }
  }

  // Два периода по 90 дней для сравнения. Сегодняшний неполный день не учитываем.
  const end = subDays(today, 1)
  return eachDayOfInterval({ start: subDays(end, 179), end }).map((day) => {
    const date = format(day, "yyyy-MM-dd")
    return { date, plays: byDate.get(date) ?? 0 }
  })
}

export function dashboardPeriod(series: DashboardDay[], period: DashboardPeriod) {
  const chartData = series.slice(-period)
  const total = chartData.reduce((sum, day) => sum + day.plays, 0)
  const previous = series.slice(-2 * period, -period).reduce((sum, day) => sum + day.plays, 0)
  const change = previous > 0 ? (total - previous) / previous : null
  return { chartData, total, change }
}
