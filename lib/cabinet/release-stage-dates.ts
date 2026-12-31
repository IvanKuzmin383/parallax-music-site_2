import { normalizePgTimestamptz, query } from "@/lib/database"
import { RELEASE_STAGES, type ReleaseStageDates } from "./release-stages"

type StatusEvent = { track_id: string | null; status: string; changed_at: Date | string }

/** Только для релиза и треков, уже проверенных getCabinetReleaseDetail по владельцу. */
export async function getReleaseStageDates(
  release: { id: string; status: string } | null,
  tracks: { id: string; status: string }[],
): Promise<ReleaseStageDates> {
  const items = release ? [release] : tracks
  if (!items.length || items.some(item => !RELEASE_STAGES.some(stage => stage.id === item.status))) return {}

  const events = await query<StatusEvent>(
    `SELECT track_id, status, changed_at FROM release_status_events
     WHERE ${release ? "release_id = ?" : "track_id = ANY(?::text[])"} ORDER BY id`,
    [release ? release.id : tracks.map(track => track.id)],
  )
  const dates = new Map<string | null, ReleaseStageDates>()
  for (const event of events) {
    const index = RELEASE_STAGES.findIndex(stage => stage.id === event.status)
    const history = dates.get(event.track_id) ?? {}
    // Возврат на предыдущий этап или повторная подача отменяют последующие даты.
    for (const stage of RELEASE_STAGES.slice(Math.max(index, 0))) delete history[stage.id]
    if (index >= 0) history[RELEASE_STAGES[index].id] = normalizePgTimestamptz(event.changed_at)
    dates.set(event.track_id, history)
  }
  if (release) return dates.get(null) ?? {}

  // В старом альбоме весь релиз достигает этапа вместе с последним треком.
  const result: ReleaseStageDates = {}
  for (const { id } of RELEASE_STAGES) {
    const times = tracks.map(track => dates.get(track.id)?.[id])
    if (times.every((time): time is string => Boolean(time))) result[id] = times.sort().at(-1)
  }
  return result
}
