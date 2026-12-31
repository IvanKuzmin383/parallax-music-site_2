import type { PoolClient } from "pg"
import { withNewMediaFiles, type NewMediaFile } from "./new-media-files"
import { lockEditableReleaseTracks, type ReleaseKind } from "./releases"
import { createTrack, removeUnreferencedMedia, type CreateTrackInput } from "./tracks"

export type NewTrackFile = NewMediaFile

export function withNewTrackFiles<T extends { ok: boolean }>(
  id: string,
  files: readonly NewTrackFile[],
  write: (client: PoolClient) => Promise<T>,
) {
  return withNewMediaFiles(id, files, write, removeUnreferencedMedia)
}

type DraftTrackInput = Omit<CreateTrackInput,
  "releaseId" | "albumId" | "trackOrder" | "artistName" | "labelName" | "coverPath" | "releaseDate" | "status"
> & { releaseId: string }

/** После копирования WAV повторно проверяем релиз и назначаем место в актуальном списке. */
export async function createTrackWithWav(source: string, kind: ReleaseKind, input: DraftTrackInput) {
  return withNewTrackFiles(input.releaseId, [
    { source, destination: input.audioPath },
  ], async client => {
    const current = await lockEditableReleaseTracks(client, input.releaseId, input.userId, kind)
    if (!current || (kind === "single" && current.tracks.length > 0)) {
      return { ok: false, status: 409, error: "Релиз изменился. Обновите страницу и проверьте треки." } as const
    }
    const { release, tracks } = current
    const track = await createTrack({
      ...input,
      trackOrder: (tracks.at(-1)?.trackOrder ?? -1) + 1,
      trackName: input.trackName || (kind === "single" ? release.title.trim() : ""),
      artistName: release.artistName || "-",
      labelName: release.labelName,
      coverPath: release.coverPath,
      releaseDate: release.releaseDate,
      status: "draft",
    }, client)
    return { ok: true, track, tracks: [...tracks, track] } as const
  })
}
