import { clientExecute, withTransaction } from "@/lib/database"
import { getReleaseById, setLockedReleaseStatus, type Release } from "@/lib/releases"
import { getTracksByReleaseId, type Track } from "@/lib/tracks"
import { releaseEntitySnapshot, tryCreateReleaseEntityVersion } from "@/lib/release-entity-versions"

export const RELEASE_RECALL_BLOCKED_MESSAGE = "Релиз уже в работе у модератора"
export const RELEASE_RECALL_BAD_STATUS_MESSAGE =
  "Вернуть на редактирование можно только релиз на модерации"

export function releaseHasCatalogNumber(
  tracks: Pick<Track, "catalogNumber">[]
): boolean {
  return tracks.some((t) => Boolean(t.catalogNumber?.trim()))
}

export function canUserRecallReleaseToDraft(
  release: Pick<Release, "status">,
  tracks: Pick<Track, "catalogNumber">[]
): boolean {
  return release.status === "on_moderation" && !releaseHasCatalogNumber(tracks)
}

export type RecallReleaseResult =
  | { ok: true; release: Release; tracks: Track[] }
  | { ok: false; error: string; status: number }

/**
 * Пользователь забирает релиз с модерации обратно в черновик,
 * пока админ не проставил артикул (ещё не "взял в работу").
 */
export async function recallReleaseToDraft(
  releaseId: string,
  userEmail: string
): Promise<RecallReleaseResult> {
  const result = await withTransaction(async client => {
    const release = await getReleaseById(releaseId, client)
    if (!release || release.userId.toLowerCase() !== userEmail.toLowerCase()) {
      return { ok: false, error: "Релиз не найден", status: 404 } as const
    }
    if (release.status !== "on_moderation") {
      return { ok: false, error: RELEASE_RECALL_BAD_STATUS_MESSAGE, status: 400 } as const
    }
    const tracks = await getTracksByReleaseId(releaseId, client)
    if (releaseHasCatalogNumber(tracks)) {
      return { ok: false, error: RELEASE_RECALL_BLOCKED_MESSAGE, status: 403 } as const
    }
    // Отзыв не меняет отметки списания Fix, в том числе у неоплаченных треков.
    const changed = await clientExecute(client,
      "UPDATE tracks SET status = 'draft', updated_at = NOW() WHERE release_id = ?", [releaseId])
    if (changed !== tracks.length) throw new Error("Не удалось вернуть все треки в черновик")
    const updatedRelease = await setLockedReleaseStatus(client, releaseId, "draft")
    return {
      ok: true, release: updatedRelease, tracks: await getTracksByReleaseId(releaseId, client),
      snapshot: releaseEntitySnapshot(release, tracks),
    } as const
  })
  if (!result.ok) return result
  await tryCreateReleaseEntityVersion({
    releaseId,
    reason: "user_recall_to_draft",
    actor: userEmail,
    snapshot: result.snapshot,
    note: "Пользователь вернул релиз на редактирование с модерации",
  })
  return { ok: true, release: result.release, tracks: result.tracks }
}
