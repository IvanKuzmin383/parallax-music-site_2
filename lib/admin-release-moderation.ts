import type { PoolClient } from "pg"
import { prepareAdminDateEdit, ReleaseDateConflict, type AdminDateEdit } from "@/lib/album-release-date-sync"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { queryOne, withTransaction } from "@/lib/database"
import {
  getReleaseByAlbumId,
  getReleaseById,
  setLockedReleaseStatus,
  type Release,
  type ReleaseStatus,
} from "@/lib/releases"
import {
  getTracksByReleaseId,
  updateLockedTrack,
  type Track,
  type TrackStatus,
} from "@/lib/tracks"
import { archiveModerationNote } from "@/lib/moderation-note-history"

/** Статусы модерации, общие для релиза и треков. */
const SHARED_MODERATION_STATUSES = new Set<string>([
  "upload_pending",
  "on_moderation",
  "sent_to_platforms",
  "approved_by_platforms",
  "released",
  "rejected",
  "postponed",
])

export function isSharedModerationStatus(status: string): boolean {
  return SHARED_MODERATION_STATUSES.has(status)
}

export async function resolveReleaseIdForTrack(track: Track): Promise<string | null> {
  if (track.releaseId) return track.releaseId
  if (track.albumId) {
    const release = await getReleaseByAlbumId(track.albumId)
    return release?.id ?? null
  }
  return null
}

type ModerationParams = {
  releaseId: string
  dateEdit?: AdminDateEdit
  status?: TrackStatus
  moderationNote?: string | null
  /** Кто меняет статус (для истории версий). */
  actor?: string | null
}

async function saveModeration(client: PoolClient, { releaseId, status, moderationNote, dateEdit }: ModerationParams) {
  // Перенос даты, отправка релиза и возврат Fix сначала блокируют одного и того же владельца.
  const ownerEmail = dateEdit?.track.userId ?? (status === "rejected"
    ? (await queryOne<{ user_id: string }>("SELECT user_id FROM releases WHERE id = ?", [releaseId], client))?.user_id
    : undefined)
  const refundOwner = ownerEmail
    ? await getCabinetUserByEmail(ownerEmail, { includeDisabled: true, lockIn: client })
    : null
  const release = await getReleaseById(releaseId, client)
  if (dateEdit && !release) throw new ReleaseDateConflict()
  if (!release) return null
  if (ownerEmail && ownerEmail.toLowerCase() !== release.userId.toLowerCase()) {
    throw new ReleaseDateConflict("Владелец релиза изменился. Обновите карточку.")
  }

  const tracks = dateEdit
    ? await prepareAdminDateEdit(client, dateEdit, release)
    : await getTracksByReleaseId(releaseId, client)
  const sharedStatus = status && isSharedModerationStatus(status) ? status : undefined
  const updatedRelease = dateEdit || sharedStatus
    ? await setLockedReleaseStatus(client, releaseId, (sharedStatus ?? release.status) as ReleaseStatus, dateEdit?.date)
    : release
  let changed = updatedRelease.status !== release.status
  let noteChanged = false
  const updatedTracks: Track[] = []
  const nextNote =
    moderationNote === undefined
      ? undefined
      : moderationNote && moderationNote.trim().length > 0
        ? moderationNote.trim()
        : null

  for (const track of tracks) {
    const patch: AdminDateEdit["patch"] = dateEdit?.track.id === track.id ? { ...dateEdit.patch } : {}
    if (dateEdit) patch.releaseDate = dateEdit.date ?? undefined
    if (sharedStatus) patch.status = sharedStatus
    if (nextNote !== undefined) {
      const prev = track.moderationNote?.trim()
      if (prev && prev !== (nextNote ?? "")) {
        patch.moderationNotesHistory = archiveModerationNote(
          track.moderationNotesHistory,
          prev,
          track.status
        )
      }
      if ((prev || "") !== (nextNote ?? "")) {
        changed = true
        noteChanged = true
      }
      patch.moderationNote = nextNote
    }
    if (Object.keys(patch).length === 0) {
      updatedTracks.push(track)
      continue
    }
    const next = await updateLockedTrack(client, track, patch, { refundOwner })
    if (!next) throw new Error("Не удалось сохранить решение по треку")
    updatedTracks.push(next)
  }

  return { release, updatedRelease, updatedTracks, nextNote, changed, noteChanged }
}

/** Уведомления и историю создаём только после успешной записи всего релиза. */
export async function applyReleaseModerationStatus(
  params: ModerationParams
): Promise<{ release: Release | null; tracks: Track[] }> {
  const { releaseId, status, actor } = params
  const saved = await withTransaction(client => saveModeration(client, params))
  if (!saved) return { release: null, tracks: [] }
  const { release, updatedRelease, updatedTracks, nextNote, changed, noteChanged } = saved
  if (changed) {
    const { tryCreateReleaseEntityVersion } = await import("@/lib/release-entity-versions")
    const noteParts: string[] = []
    if (status !== undefined) noteParts.push(`status→${status}`)
    if (nextNote !== undefined) noteParts.push(nextNote ? `note: ${nextNote}` : "note: cleared")
    await tryCreateReleaseEntityVersion({
      releaseId,
      reason: "admin_status_change",
      actor: actor ?? "admin",
      note: noteParts.join("; ") || null,
    })

    const { tryNotifyReleaseModeration } = await import("@/lib/cabinet-notifications")
    await tryNotifyReleaseModeration({
      releaseUserKey: release.userId,
      releaseId,
      releaseTitle: updatedRelease.title,
      prevStatus: release.status,
      nextStatus: status,
      nextNote,
      noteChanged,
    })

    try {
      const { resolveCabinetUserId } = await import("@/lib/cabinet-notifications")
      const { tryEvaluateAchievements } = await import("@/lib/cabinet-achievements")
      const uid = await resolveCabinetUserId(release.userId)
      await tryEvaluateAchievements(uid)
    } catch (e) {
      console.error("[admin-release-moderation] achievements hook failed", e)
    }
  }

  return { release: updatedRelease, tracks: updatedTracks }
}
