import type { PoolClient } from "pg"
import { withNewMediaFiles, type NewMediaFile } from "./new-media-files"
import { createTrack, removeUnreferencedMedia, type CreateTrackInput } from "./tracks"

export type NewTrackFile = NewMediaFile

export function withNewTrackFiles<T extends { ok: boolean }>(
  id: string,
  files: readonly NewTrackFile[],
  write: (client: PoolClient) => Promise<T>,
) {
  return withNewMediaFiles(id, files, write, removeUnreferencedMedia)
}

/** У нового трека мастера обложка уже принадлежит релизу, создаётся только WAV. */
export async function createTrackWithWav(source: string, input: CreateTrackInput) {
  const result = await withNewTrackFiles(input.releaseId ?? "single", [
    { source, destination: input.audioPath },
  ], async client => ({ ok: true, track: await createTrack(input, client) }))
  return result.track
}
