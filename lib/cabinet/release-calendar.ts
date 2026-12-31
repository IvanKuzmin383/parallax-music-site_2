import { format, startOfMonth } from "date-fns"
import { getEarliestAvailableReleaseDate } from "@/lib/release-date-tiers"
import { addWorkingDays } from "@/lib/release-date-validation"

/** Свободный день определяет только начальный месяц, даже если доступен лишь платный срок. */
export function getReleaseCalendarView(
  selected: Date | undefined,
  occupied: ReadonlySet<string>,
  today = new Date(),
) {
  let first = selected ?? getEarliestAvailableReleaseDate(today)
  if (!selected) {
    while (occupied.has(format(first, "yyyy-MM-dd"))) first = addWorkingDays(first, 1)
  }

  return { selected, defaultMonth: startOfMonth(first) }
}
