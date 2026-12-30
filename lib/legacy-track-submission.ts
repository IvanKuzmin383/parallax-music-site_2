import type { PoolClient } from "pg"
import { randomUUID } from "node:crypto"
import path from "node:path"
import { lockMediaGroup, setLockedCover } from "./album-cover-sync"
import { setLockedAlbumReleaseDate } from "./album-release-date-sync"
import { createAlbum } from "./albums"
import { checkUploadArtistSlots, getUploadArtistPolicyViolationWithSlots, normalizeArtistForPolicy } from "./cabinet-upload-artist-policy"
import { getCabinetUserByEmail, type CabinetUser } from "./cabinet-users"
import { normalizePgTimestamptz } from "./database"
import { chargeFixPackCreditsForTracks } from "./fix-pack-moderation-credits"
import { shouldDeductFixPackCreditsOnUpload } from "./fix-pricing-legacy"
import { archiveModerationNote } from "./moderation-note-history"
import { withNewTrackFiles, type NewTrackFile } from "./new-track-files"
import { checkSubscriptionTrackLimit } from "./subscription-track-limit-server"
import {
  createTrack, getTrackById, removeUnreferencedMedia, updateLockedTrack,
  type CreateTrackInput, type Track,
} from "./tracks"
import { getUploadDraftById, markUploadDraftFinalized, type UploadDraft } from "./upload-drafts"

type Owner = Pick<CabinetUser, "id" | "email" | "subscriptionName">
const conflict = { ok: false, status: 409, error: "Трек или черновик изменился. Обновите страницу." } as const
const insufficient = { ok: false, status: 403, error: "Недостаточно оплаченных треков Fix" } as const

type ArtistBatch = { artistName: string; tracksToAdd: number; excludeTrackIds?: string[] }

async function checkLegacyArtist(owner: Owner, batch: ArtistBatch, client?: PoolClient) {
  if (owner.subscriptionName === "Fix") return null
  const limit = await checkSubscriptionTrackLimit(owner, batch, client)
  if (limit) return limit
  // Занимаем свободный слот только во время отправки, после проверки количества.
  const error = client
    ? await getUploadArtistPolicyViolationWithSlots(owner, batch.artistName, client)
    : await checkUploadArtistSlots(owner, batch.artistName)
  return error ? { ok: false, error, status: 400 } as const : null
}

/** Уже отправленные треки остаются в общем счётчике. Заново учитываем только отправляемые. */
export async function checkLegacyAlbumArtists(owner: Owner, tracks: Track[], client?: PoolClient) {
  if (owner.subscriptionName === "Fix") return null
  const batches = new Map<string, { artistName: string; ids: string[] }>()
  for (const track of tracks.filter(isPendingLegacyTrack)) {
    const key = normalizeArtistForPolicy(track.artistName)
    const batch = batches.get(key) ?? { artistName: track.artistName, ids: [] }
    batch.ids.push(track.id)
    batches.set(key, batch)
  }
  // Если не проходит второй артист, откатываем и первую привязку слота.
  if (client && batches.size > 1) await client.query("SAVEPOINT album_artists")
  for (const { artistName, ids } of batches.values()) {
    const blocked = await checkLegacyArtist(owner, { artistName, tracksToAdd: ids.length, excludeTrackIds: ids }, client)
    if (blocked) {
      if (client && batches.size > 1) await client.query("ROLLBACK TO SAVEPOINT album_artists")
      return blocked
    }
  }
  return null
}

/** Исключаем только треки из БД, принадлежность которых уже проверена при расчёте заказа. */
export async function checkLegacyDraftArtists(
  owner: Owner, draft: UploadDraft, source: Track | null, albumTracks?: Track[],
) {
  if (owner.subscriptionName === "Fix") return null
  if (albumTracks) return checkLegacyAlbumArtists(owner, albumTracks)
  const { payload } = draft
  if (draft.kind === "album") {
    const tracksToAdd = Array.isArray(payload.albumTracks) ? payload.albumTracks.length : 0
    if (!tracksToAdd) return { ok: false, error: "Добавьте треки альбома", status: 400 } as const
    return checkLegacyArtist(owner, { artistName: String(payload.albumArtistName ?? "").trim(), tracksToAdd })
  }
  return checkLegacyArtist(owner, {
    artistName: String(payload.artistName ?? source?.artistName ?? "").trim(),
    tracksToAdd: 1,
    excludeTrackIds: source ? [source.id] : [],
  })
}

async function lockOwner(client: PoolClient, owner: Owner) {
  const user = await getCabinetUserByEmail(owner.email, { lockIn: client })
  return user && user.id === owner.id && user.subscriptionName === owner.subscriptionName ? user : null
}

async function lockMatchingDraft(client: PoolClient, email: string, draft: UploadDraft) {
  const current = await getUploadDraftById(draft.id, client)
  return current && current.userId.toLowerCase() === email.toLowerCase() && current.status === draft.status &&
    current.status !== "expired" && current.status !== "cancelled" &&
    current.kind === draft.kind && current.albumId === draft.albumId && current.bundleOrderId === draft.bundleOrderId &&
    current.payload.sourceTrackId === draft.payload.sourceTrackId &&
    normalizePgTimestamptz(current.updatedAt) === normalizePgTimestamptz(draft.updatedAt)
}

/** Первое списание фиксируем вместе с созданием треков, иначе отказу нечего возвращать. */
export async function submitNewLegacyTracks(
  owner: Owner,
  draft: UploadDraft,
  inputs: CreateTrackInput[],
  albumInput?: Parameters<typeof createAlbum>[0],
  files: NewTrackFile[] = [],
) {
  return withNewTrackFiles(draft.id, files, async client => {
    const user = await lockOwner(client, owner)
    if (!user || draft.status === "finalized" || !await lockMatchingDraft(client, user.email, draft)) return conflict
    const artistName = albumInput?.artistName ?? inputs[0]?.artistName ?? ""
    const artistKey = normalizeArtistForPolicy(artistName)
    if (!inputs.length || !artistKey || inputs.some(t => normalizeArtistForPolicy(t.artistName) !== artistKey)) return conflict
    const blocked = await checkLegacyArtist(user, { artistName, tracksToAdd: inputs.length }, client)
    if (blocked) return blocked
    const charges = inputs.map(() => ({ fixPackCreditsCharged: false }))
    if (!await chargeFixPackCreditsForTracks(client, user, charges)) return insufficient
    const album = albumInput ? await createAlbum(albumInput, client) : undefined
    const tracks: Track[] = []
    for (const data of inputs) {
      tracks.push(await createTrack({
        ...data, userId: user.email, albumId: album?.id, status: "on_moderation",
        fixPackCreditsCharged: shouldDeductFixPackCreditsOnUpload(user),
      }, client))
    }
    const finalized = await markUploadDraftFinalized(draft.id, client, album?.id)
    if (!finalized) throw new Error("Не удалось завершить отправку черновика")
    return { ok: true, tracks, album, draft: finalized } as const
  })
}

type TrackEdit = { sourceTrack: Track; changes: Parameters<typeof updateLockedTrack>[2]; draft: UploadDraft }
type Submission = { albumId: string; releaseDate?: string; tracks: Track[]; draft: UploadDraft | null } | TrackEdit

/** До подтверждения списания старые файлы должны оставаться пригодными для чтения. */
export async function resubmitLegacyTrackFiles(
  owner: Owner,
  edit: TrackEdit,
  audio: { source: string; dir: string },
  cover?: { source: string; dir: string; ext: string }
) {
  const { sourceTrack } = edit
  const key = randomUUID()
  const audioPath = path.join(audio.dir, key + ".wav")
  const coverPath = cover && path.join(cover.dir, key + "." + cover.ext)
  const files: NewTrackFile[] = [{ source: audio.source, destination: audioPath }]
  if (cover && coverPath) files.push({ source: cover.source, destination: coverPath })
  const result = await resubmitLegacyTracks(owner, {
    ...edit,
    changes: { ...edit.changes, audioPath, ...(coverPath ? { coverPath, needsAiCover: false } : {}) },
  }, files)
  if (result.ok) {
    await removeUnreferencedMedia(sourceTrack.audioPath, sourceTrack.id)
    if (coverPath) await removeUnreferencedMedia(sourceTrack.coverPath, sourceTrack.id)
  }
  return result
}

export function isPendingLegacyTrack(track: Pick<Track, "status" | "releaseId">) {
  // В едином мастере оплата и отправка проверяются вместе с релизом.
  return !track.releaseId && (track.status === "upload_pending" || track.status === "rejected")
}

/** У старого мастера одиночный трек правят по sourceTrackId, альбом - по albumId. */
export async function resubmitLegacyTracks(
  owner: Owner,
  input: Submission,
  files: NewTrackFile[] = [],
) {
  return withNewTrackFiles(owner.id, files, async client => {
    const user = await lockOwner(client, owner)
    if (!user) return conflict
    const email = user.email.toLowerCase()
    const { draft } = input
    const albumId = "albumId" in input ? input.albumId : input.sourceTrack.albumId
    const group = albumId ? await lockMediaGroup(client, email, { albumId }) : null
    if (albumId && !group) return conflict
    let tracks: Track[]
    if ("albumId" in input) {
      if (draft && (draft.kind !== "album" || draft.albumId !== input.albumId)) return conflict
      const original = new Map(input.tracks.map(t => [t.id, t]))
      if (!group || group.tracks.length !== original.size || group.tracks.some(t =>
        original.get(t.id)?.status !== t.status || original.get(t.id)?.releaseDate !== t.releaseDate ||
        original.get(t.id)?.audioPath !== t.audioPath)) return conflict
      tracks = group.tracks
    } else {
      const track = group ? group.tracks.find(t => t.id === input.sourceTrack.id)
        : await getTrackById(input.sourceTrack.id, client)
      if (!track || track.userId.toLowerCase() !== email || track.status !== input.sourceTrack.status ||
          track.releaseId || track.releaseDate !== input.sourceTrack.releaseDate || track.coverPath !== input.sourceTrack.coverPath ||
          track.audioPath !== input.sourceTrack.audioPath || track.albumId !== input.sourceTrack.albumId ||
          (track.status !== "upload_pending" && track.status !== "rejected") ||
          !draft || draft.kind !== "single" || draft.status === "finalized" ||
          typeof draft.payload.sourceTrackId !== "string" || draft.payload.sourceTrackId.trim() !== track.id) return conflict
      tracks = [track]
    }

    if (draft && !await lockMatchingDraft(client, email, draft)) return conflict
    const pending = "albumId" in input ? tracks.filter(isPendingLegacyTrack) : tracks
    const blocked = "albumId" in input
      ? await checkLegacyAlbumArtists(user, tracks, client)
      : await checkLegacyArtist(user, {
          artistName: input.changes.artistName ?? tracks[0].artistName, tracksToAdd: 1, excludeTrackIds: [tracks[0].id],
        }, client)
    if (blocked) return blocked
    if (!await chargeFixPackCreditsForTracks(client, user, pending)) return insufficient
    // Нельзя менять обложку или срок до проверки WAV, заказа и слотов Fix.
    if (group && albumId && pending.length) {
      const date = "albumId" in input ? input.releaseDate : input.changes.releaseDate
      if (date) await setLockedAlbumReleaseDate(client, albumId, email, group.tracks, date)
      if ("changes" in input && input.changes.coverPath) {
        await setLockedCover(client, group, input.changes.coverPath)
      }
    }
    const result = new Map(tracks.map(track => [track.id, track]))
    for (const track of pending) {
      const note = track.moderationNote?.trim()
      const updated = await updateLockedTrack(client, track, {
        ...("changes" in input ? input.changes : {}),
        status: "on_moderation",
        fixPackCreditsCharged: shouldDeductFixPackCreditsOnUpload(user) || track.fixPackCreditsCharged,
        ...(note ? {
          moderationNote: null,
          moderationNotesHistory: archiveModerationNote(track.moderationNotesHistory, note, track.status),
        } : {}),
      })
      if (!updated) throw new Error("Не удалось обновить трек")
      result.set(track.id, updated)
    }
    let finalized = draft
    if (draft && draft.status !== "finalized") {
      finalized = await markUploadDraftFinalized(draft.id, client)
      if (!finalized) throw new Error("Не удалось обновить черновик")
    }
    const original = "albumId" in input ? input.tracks : [input.sourceTrack]
    return { ok: true, tracks: original.map(track => result.get(track.id)!), draft: finalized } as const
  })
}
