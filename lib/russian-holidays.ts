// Пятидневная рабочая неделя РФ. Постоянные праздники по ст. 112 ТК РФ
// учитываются даже для подписок, оформленных на несколько лет вперёд.
const holidays = [
  "01-01", "01-02", "01-03", "01-04", "01-05", "01-06", "01-07", "01-08",
  "02-23", "03-08", "05-01", "05-09", "06-12", "11-04",
]

// Только переносы из постановлений Правительства РФ. В паре сначала исходный день,
// затем новый выходной. Пустой список допустим только после проверки конкретного года.
const transfers: ReadonlyMap<number, readonly [string, string][]> = new Map([
  [2025, [ // 04.10.2024 № 1335
    ["01-04", "05-02"], ["01-05", "12-31"], ["02-23", "05-08"],
    ["03-08", "06-13"], ["11-01", "11-03"],
  ]],
  [2026, [ // 24.09.2025 № 1466
    ["01-03", "01-09"], ["01-04", "12-31"],
  ]],
  [2027, [ // 17.09.2026 № 1187
    ["01-02", "11-05"], ["01-03", "12-31"], ["02-20", "02-22"],
  ]],
])

export function hasRussianCalendarTransfers(year: number): boolean {
  return transfers.has(year)
}

function weekend(date: Date) {
  return date.getUTCDay() === 0 || date.getUTCDay() === 6
}

function buildCalendar(year: number) {
  const daysOff = new Set(holidays.map(day => year + "-" + day))
  const workingWeekends = new Set<string>()
  const moved = new Set<string>()
  for (const [from, to] of transfers.get(year) ?? []) {
    const source = year + "-" + from
    moved.add(source)
    if (!daysOff.has(source)) workingWeekends.add(source)
    daysOff.add(year + "-" + to)
  }
  for (const day of holidays) {
    // Январские выходные переносятся только отдельным постановлением.
    const ymd = year + "-" + day
    if (day.startsWith("01-") || moved.has(ymd)) continue
    const date = new Date(ymd + "T00:00:00Z")
    if (!weekend(date)) continue
    // Для остальных совпадений действует перенос на ближайший рабочий день.
    let next: string
    do {
      date.setUTCDate(date.getUTCDate() + 1)
      next = date.toISOString().slice(0, 10)
    } while (daysOff.has(next) || (weekend(date) && !workingWeekends.has(next)))
    daysOff.add(next)
  }
  return { daysOff, workingWeekends }
}

const calendars = new Map<number, ReturnType<typeof buildCalendar>>()

/** Входная дата уже приведена к московскому календарю. */
export function isRussianBusinessDayYmd(ymd: string): boolean {
  const year = Number(ymd.slice(0, 4))
  let calendar = calendars.get(year)
  if (!calendar) {
    calendar = buildCalendar(year)
    calendars.set(year, calendar)
  }
  if (calendar.daysOff.has(ymd)) return false
  return calendar.workingWeekends.has(ymd) || !weekend(new Date(ymd + "T00:00:00Z"))
}
