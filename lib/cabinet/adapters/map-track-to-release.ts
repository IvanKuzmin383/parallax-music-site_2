import type { ReleaseView } from "../types"
import type { Track } from "@/lib/tracks"
import type { Release } from "@/lib/releases"
import type { Album } from "@/lib/albums"
import { shouldShowModerationNoteToArtist } from "@/lib/moderation-note-history"
import { isTrackSmartlinkPublic, SMARTLINK_SLUG_REGEX } from "@/lib/smartlink-track-visibility"

/** Выборка каталога не требует текста песни, данных о правах и путей к аудио. */
export type CardTrack = Pick<Track,
  | "id" | "releaseId" | "albumId" | "trackOrder" | "trackName" | "artistName"
  | "status" | "releaseDate" | "upc" | "coverPath" | "moderationNote" | "platformLinks"
  | "smartlinkSlug" | "smartlinkPublic" | "aiAnalysisText"
>

function getPublicSmartlinkSlug(tracks: CardTrack[]): string | undefined {
  for (const track of tracks) {
    const slug = track.smartlinkSlug
    if (slug && SMARTLINK_SLUG_REGEX.test(slug) && isTrackSmartlinkPublic(track)) return slug
  }
}

const TRACK_STATUS_LABELS: Record<string, string> = {
  draft: "Черновик",
  upload_pending: "Требуется доработка",
  on_moderation: "На модерации",
  sent_to_platforms: "Отправлен агрегатору",
  approved_by_platforms: "Отправлен на площадки",
  released: "Выпущен",
  rejected: "Отклонён",
  postponed: "Отозван",
}

export const RELEASE_STATUS_LABELS: Record<string, string> = {
  draft: "Черновик",
  awaiting_payment: "Ожидает оплаты",
  upload_pending: "Требуется доработка",
  on_moderation: "На модерации",
  sent_to_platforms: "Отправлен агрегатору",
  approved_by_platforms: "Отправлен на площадки",
  released: "Выпущен",
  rejected: "Отклонён",
  postponed: "Отозван",
}

/** Чем меньше индекс - тем "важнее" показать этот статус на групповой карточке. */
export const TRACK_STATUS_PRIORITY: Record<string, number> = {
  rejected: 0,
  postponed: 1,
  on_moderation: 2,
  upload_pending: 3,
  sent_to_platforms: 4,
  approved_by_platforms: 5,
  released: 6,
  draft: 7,
}

function platformsFromTrack(track: CardTrack): string[] {
  const platforms: string[] = []
  if (!track.platformLinks) return platforms
  const links = track.platformLinks
  if (links.yandex) platforms.push("Яндекс Музыка")
  if (links.spotify) platforms.push("Spotify")
  if (links.vk) platforms.push("VK Музыка")
  if (links.appleMusic) platforms.push("Apple Music")
  if (links.youtubeMusic) platforms.push("YouTube Music")
  if (links.sberzvuk) platforms.push("Звук")
  if (links.kion) platforms.push("МТС КИОН")
  return platforms
}

function sortTracks(tracks: CardTrack[]): CardTrack[] {
  return [...tracks].sort((a, b) => (a.trackOrder ?? 0) - (b.trackOrder ?? 0))
}

export function trackSummaries(tracks: CardTrack[]): Array<{ id: string; name: string }> {
  return sortTracks(tracks).map((t) => ({
    id: t.id,
    name: t.trackName.trim() || "Без названия",
  }))
}

function pickGroupTrack(tracks: CardTrack[]): CardTrack | null {
  let best: CardTrack | null = null
  let bestPri = Number.POSITIVE_INFINITY
  for (const t of tracks) {
    const pri = TRACK_STATUS_PRIORITY[t.status] ?? 50
    if (pri < bestPri) {
      bestPri = pri
      best = t
    }
  }
  return best
}

function pickGroupStatus(tracks: CardTrack[]): string {
  const best = pickGroupTrack(tracks)
  if (!best) return "На модерации"
  return TRACK_STATUS_LABELS[best.status] ?? best.status
}

function pickArtistModerationNote(
  status: string | null | undefined,
  tracks: CardTrack[]
): string | null {
  if (!shouldShowModerationNoteToArtist(status)) return null
  for (const track of tracks) {
    const note = track.moderationNote?.trim()
    if (note) return note
  }
  return null
}

function mergePlatforms(tracks: CardTrack[]): string[] {
  const set = new Set<string>()
  for (const t of tracks) {
    for (const p of platformsFromTrack(t)) set.add(p)
  }
  return [...set]
}

/** Одна карточка = один трек (сингл без сущности релиза). */
export function mapTrackToRelease(track: CardTrack, trackCount = 1): ReleaseView {
  const format: "single" | "album" = track.albumId ? "album" : "single"

  const aiAnalysisText = track.aiAnalysisText?.trim() || null

  if (track.status === "draft") {
    return {
      id: track.releaseId ?? track.id,
      coverUrl: track.coverPath
        ? track.releaseId
          ? `/api/cabinet/releases/${track.releaseId}/cover`
          : `/api/cabinet/uploads/cover/${track.id}`
        : undefined,
      title: track.trackName,
      artist: track.artistName,
      upc: track.upc?.trim() || undefined,
      status: "Черновик",
      releaseDate: track.releaseDate,
      kind: "draft" as const,
      format,
      trackCount,
      tracks: [{ id: track.id, name: track.trackName.trim() || "Без названия" }],
      aiAnalysisText,
      smartlinkSlug: track.smartlinkSlug?.trim() || null,
      smartlinkPublic: track.smartlinkPublic === true,
    }
  }

  return {
    id: track.id,
    coverUrl: track.coverPath ? `/api/cabinet/uploads/cover/${track.id}` : undefined,
    title: track.trackName,
    artist: track.artistName,
    upc: track.upc?.trim() || undefined,
    status: TRACK_STATUS_LABELS[track.status] ?? track.status,
    releaseDate: track.releaseDate,
    platforms: platformsFromTrack(track),
    kind: track.albumId ? "album" : "track",
    format: "single",
    trackCount: 1,
    tracks: [{ id: track.id, name: track.trackName.trim() || "Без названия" }],
    releaseStatus: track.status,
    moderationNote: pickArtistModerationNote(track.status, [track]),
    aiAnalysisText,
    smartlinkSlug: track.smartlinkSlug?.trim() || null,
    smartlinkPublic: track.smartlinkPublic === true,
    publicSmartlinkSlug: getPublicSmartlinkSlug([track]),
  }
}

export function isDraftLikeStatus(status: string) {
  return status === "draft" || status === "awaiting_payment" || status === "upload_pending" || status === "rejected"
}

export function mapReleaseEntityToView(
  release: Pick<Release, "id" | "kind" | "title" | "artistName" | "coverPath" | "releaseDate" | "status" | "upc" | "wizardStep" | "aiAnalysisText">,
  tracks: CardTrack[] = [],
): ReleaseView {
  const summaries = trackSummaries(tracks)
  const isDraftLike = isDraftLikeStatus(release.status)
  return {
    id: release.id,
    coverUrl: release.coverPath ? `/api/cabinet/releases/${release.id}/cover` : undefined,
    title: release.title || (release.kind === "album" ? "Альбом (черновик)" : "Релиз (черновик)"),
    artist: release.artistName || "-",
    upc: release.upc?.trim() || tracks.map((track) => track.upc?.trim()).find(Boolean),
    status: RELEASE_STATUS_LABELS[release.status] ?? release.status,
    releaseDate: release.releaseDate,
    kind: isDraftLike ? "draft" : release.kind === "album" ? "album" : "track",
    format: release.kind === "album" ? "album" : "single",
    trackCount: summaries.length,
    tracks: summaries,
    wizardStep: release.wizardStep,
    releaseStatus: release.status,
    moderationNote: pickArtistModerationNote(release.status, tracks),
    platforms: mergePlatforms(tracks),
    aiAnalysisText: release.aiAnalysisText?.trim() || null,
    smartlinkSlug:
      tracks.map((t) => t.smartlinkSlug?.trim()).find(Boolean) || null,
    smartlinkPublic: tracks.some((t) => t.smartlinkPublic === true),
    publicSmartlinkSlug: getPublicSmartlinkSlug(tracks),
  }
}

/** Группа треков одного альбома (без строки в `releases`). */
export function mapAlbumTracksToRelease(
  albumId: string,
  tracks: CardTrack[],
  album?: Pick<Album, "title" | "artistName" | "releaseDate"> | null,
): ReleaseView {
  const ordered = sortTracks(tracks)
  const first = ordered[0]
  const groupTrack = pickGroupTrack(ordered)
  const summaries = trackSummaries(ordered)
  const aiAnalysisText =
    ordered.map((t) => t.aiAnalysisText?.trim()).find(Boolean) || null
  const releaseStatus = groupTrack?.status

  return {
    id: albumId,
    coverUrl: first?.coverPath ? `/api/cabinet/uploads/cover/${first.id}` : undefined,
    title: album?.title?.trim() || first?.trackName?.trim() || "Альбом",
    artist: album?.artistName?.trim() || first?.artistName || "-",
    upc: ordered.map((track) => track.upc?.trim()).find(Boolean),
    status: pickGroupStatus(ordered),
    releaseDate: album?.releaseDate ?? first?.releaseDate,
    platforms: mergePlatforms(ordered),
    kind: "album",
    format: "album",
    trackCount: summaries.length,
    tracks: summaries,
    releaseStatus,
    moderationNote: pickArtistModerationNote(releaseStatus, ordered),
    aiAnalysisText,
    smartlinkSlug:
      ordered.map((t) => t.smartlinkSlug?.trim()).find(Boolean) || null,
    smartlinkPublic: ordered.some((t) => t.smartlinkPublic === true),
    publicSmartlinkSlug: getPublicSmartlinkSlug(ordered),
  }
}

/** "Сингл · 1 трек" / "Альбом · 12 треков" */
export function formatReleaseKindMeta(release: Pick<ReleaseView, "format" | "trackCount" | "kind">): string | null {
  const format =
    release.format ??
    (release.kind === "album" ? "album" : release.kind === "track" ? "single" : null)
  if (!format) {
    if (release.kind === "draft") {
      const count = Math.max(0, release.trackCount ?? 0)
      if (count > 1) return `Альбом · ${pluralizeTracks(count)}`
      return count === 1 ? `Сингл · ${pluralizeTracks(1)}` : "Черновик"
    }
    return null
  }
  const count = Math.max(format === "single" ? 1 : 0, release.trackCount ?? (format === "single" ? 1 : 0))
  if (format === "single") return `Сингл · ${pluralizeTracks(Math.max(1, count))}`
  return `Альбом · ${pluralizeTracks(count)}`
}

export function releaseStatusHint(release: ReleaseView): string {
  const raw = release.releaseStatus
  const label = release.status
  if (raw === "upload_pending" || label.includes("доработ")) {
    return "Необходимо внести изменения в материалы релиза"
  }
  if (raw === "awaiting_payment" || label.includes("оплат")) {
    return "Оплатите услуги, чтобы отправить релиз на модерацию"
  }
  if (raw === "draft" || label === "Черновик" || release.kind === "draft") {
    return "Продолжите заполнение и отправку релиза"
  }
  if (raw === "on_moderation" || label.includes("модерац")) {
    return "Релиз на проверке у модераторов"
  }
  if (raw === "sent_to_platforms" || label.includes("агрегатор")) {
    return "Релиз отправлен агрегатору"
  }
  if (raw === "approved_by_platforms" || label.includes("площадк")) {
    return "Релиз отправлен на площадки"
  }
  if (raw === "released" || label === "Выпущен") {
    return "Релиз доступен на всех площадках"
  }
  if (raw === "rejected" || label.includes("Отклон")) {
    return "Релиз отклонён модерацией"
  }
  if (raw === "postponed" || label === "Отозван" || label === "Отложен") {
    return "Релиз отозван"
  }
  return "Статус релиза обновляется автоматически"
}

function pluralizeTracks(n: number): string {
  const abs = Math.abs(n) % 100
  const last = abs % 10
  if (abs > 10 && abs < 20) return `${n} треков`
  if (last === 1) return `${n} трек`
  if (last >= 2 && last <= 4) return `${n} трека`
  return `${n} треков`
}

export function isReleaseInProgress(release: ReleaseView): boolean {
  return (
    release.kind === "draft" ||
    release.releaseStatus === "upload_pending" ||
    release.releaseStatus === "rejected" ||
    release.status.includes("модерац") ||
    release.status.includes("доработ") ||
    release.status.includes("Ожидает") ||
    release.status.includes("Черновик")
  )
}

export function releaseNeedsRevision(release: ReleaseView): boolean {
  return (
    release.releaseStatus === "upload_pending" ||
    release.status.includes("доработ")
  )
}

export function releaseIsRejected(release: ReleaseView): boolean {
  return (
    release.releaseStatus === "rejected" ||
    release.status.includes("Отклон")
  )
}

export function releaseContinueHref(release: ReleaseView): string {
  // Доработка / отклонение: сразу вкладка "Проверка", где комментарий модерации.
  if (releaseNeedsRevision(release) || releaseIsRejected(release)) {
    return `/cabinet/upload/${release.id}?step=6`
  }
  if (release.kind !== "draft") return "/cabinet/distribution/music"
  const step = release.wizardStep ?? 1
  if (release.releaseStatus === "awaiting_payment") {
    return `/cabinet/upload/${release.id}?step=6`
  }
  return `/cabinet/upload/${release.id}?step=${step}`
}

/** Подпись CTA для черновика / доработки. */
export function releaseContinueLabel(release: ReleaseView): string {
  if (releaseNeedsRevision(release)) {
    return "Исправить"
  }
  if (
    release.releaseStatus === "awaiting_payment" ||
    release.status.includes("Ожидает оплаты")
  ) {
    return "Оплатить"
  }
  return "Продолжить"
}
