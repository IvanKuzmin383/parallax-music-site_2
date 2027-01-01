import path from "node:path"
import { queryOne } from "@/lib/database"
import { getTrackById, getTracksByAlbumId } from "@/lib/tracks"
import { getReleaseById } from "@/lib/releases"
import { getReleaseStageDates } from "@/lib/cabinet/release-stage-dates"
import { inspectReleaseAudio } from "@/lib/cabinet/release-audio"
import { checkSmartlinkPreviews } from "@/lib/smartlink-preview-maintenance"

/** Проверка для администратора. Только чтение файлов и БД. */
export async function getAudioReadiness(id: string, now = Date.now()) {
  const track = await getTrackById(id)
  if (!track) return null
  const release = track.releaseId ? await getReleaseById(track.releaseId) : null
  const sameOwner = (item: { userId: string }) => item.userId.toLowerCase() === track.userId.toLowerCase()
  if (release && !sameOwner(release)) return null
  const tracks = !release && track.albumId
    ? (await getTracksByAlbumId(track.albumId)).filter(sameOwner) : [track]
  const dates = await getReleaseStageDates(release, tracks)
  const audio = (await inspectReleaseAudio(release, [track], dates.released, now))[id]
  const shared = Boolean(track.audioPath && await queryOne(
    `SELECT 1 FROM tracks WHERE id <> ? AND audio_path = ? LIMIT 1`, [id, track.audioPath],
  ))
  const clips = await checkSmartlinkPreviews(false, id)
  const released = track.status === "released" && (!release || release.status === "released")
  const elapsed = Boolean(audio.retainUntil && now >= Date.parse(audio.retainUntil))
  return {
    ...audio, shared, released, elapsed,
    filename: track.audioPath ? path.basename(track.audioPath) : null,
    previews: clips.ready, missing: clips.missing.length,
    ready: released && elapsed && audio.state === "available" && !shared && !clips.missing.length,
  }
}

export type AudioReadiness = NonNullable<Awaited<ReturnType<typeof getAudioReadiness>>>
