import { lstat } from "node:fs/promises"
import path from "node:path"
import { getUploadsBasePath } from "@/lib/tracks"

export const RELEASE_AUDIO_DAYS = 7
const dayMs = 86_400_000

type Item = { status: string; releaseDate?: string }
type AudioTrack = Item & { id: string; audioPath: string }
export type ReleaseAudioState = {
  state: "available" | "archived" | "unavailable"
  retainUntil: string | null
}

/** Семь полных суток от последнего перехода в «Выпущен». Плановая дата не разрешает удаление. */
export function audioRetentionEnd(releasedAt?: string): number | null {
  const time = Date.parse(releasedAt ?? "")
  return Number.isFinite(time) ? time + RELEASE_AUDIO_DAYS * dayMs : null
}

// У части старого каталога нет истории. Дата выхода пригодна только для
// пояснения уже отсутствующего файла, с запасом до конца дня по Москве.
function historicalArchiveDate(date?: string) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return Infinity
  const start = Date.parse(date + "T00:00:00+03:00")
  return start + (RELEASE_AUDIO_DAYS + 1) * dayMs
}

export async function inspectReleaseAudio(
  release: Item | null, tracks: AudioTrack[], releasedAt?: string, now = Date.now(),
): Promise<Record<string, ReleaseAudioState>> {
  const unavailable: ReleaseAudioState = { state: "unavailable", retainUntil: null }
  const audioRoot = await getUploadsBasePath(true).then(root => path.join(root, "audio")).catch(() => null)
  const mounted = audioRoot && await lstat(audioRoot).then(dir => dir.isDirectory(), () => false)

  async function inspect(track: AudioTrack): Promise<ReleaseAudioState> {
    if (!mounted || !audioRoot || !track.audioPath?.trim()) return unavailable
    const file = path.resolve(track.audioPath)
    if (path.dirname(file) !== audioRoot) return unavailable
    const released = (release ?? track).status === "released"
    const end = released ? audioRetentionEnd(releasedAt) : null
    try {
      const info = await lstat(file)
      if (!info.isFile() || !info.size) return unavailable
      return { state: "available", retainUntil: end !== null ? new Date(end).toISOString() : null }
    } catch (error) {
      const archiveDate = end ?? historicalArchiveDate(release?.releaseDate || track.releaseDate)
      if ((error as NodeJS.ErrnoException).code === "ENOENT" && released && now >= archiveDate) {
        return { state: "archived", retainUntil: null }
      }
      return unavailable
    }
  }
  return Object.fromEntries(await Promise.all(tracks.map(async track => [track.id, await inspect(track)] as const)))
}
