import { format } from "date-fns"
import type { Track, TrackStatus } from "@/lib/tracks"
import type { UploadDraft, UploadDraftPayload } from "@/lib/upload-drafts"
import { type PlatformLinks } from "@/lib/smartlink-platforms"
import { GENRES, normalizeStreamingScope, type TrackStreamingScope } from "@/lib/track-constants"
import { DEFAULT_RELEASE_LABEL_NAME } from "@/lib/release-label"
import { toReleaseDateYyyyMmDd } from "@/lib/release-date-validation"

export type AdminAlbum = {
  albumLink?: import("@/lib/albums").AlbumLink
  id: string
  title: string
  artistName: string
}

export function getReleaseLabelName(labelName?: string | null): string {
  const trimmed = typeof labelName === "string" ? labelName.trim() : ""
  return trimmed || DEFAULT_RELEASE_LABEL_NAME
}

export type TrackDraft = {
  trackName: string
  artistName: string
  labelName: string
  /** Email владельца (как в cabinet_users / user_id трека) */
  userId: string
  genre: string
  mood: string
  shortDescription: string
  lyricsText: string
  musicAuthor: string
  lyricsAuthor: string
  backingAuthor: string
  tiktokSoundStartSec: number | null
  musicRights: string
  musicAiService: string
  lyricsRights: string
  performanceRights: string
  isInstrumental: boolean
  status: TrackStatus
  releaseDate: string
  streamingScope: TrackStreamingScope
  transferFromOtherDistributor: boolean
  catalogNumber: string
  upc: string
  isrc: string
  previousDistributor: string
  originalReleaseDate: string
  moderationNote: string
  aiAnalysisText: string
  albumId: string
  platformLinks: PlatformLinks
  smartlinkSlug: string
}

export function buildTrackReleaseDatePatch(previous: string | null | undefined, next: string) {
  const expectedReleaseDate = toReleaseDateYyyyMmDd(previous)
  const releaseDate = next.trim() || null
  return releaseDate === expectedReleaseDate ? {} : { releaseDate, expectedReleaseDate }
}

export function trackToDraft(t: Track): TrackDraft {
  return {
    trackName: t.trackName,
    artistName: t.artistName,
    labelName: getReleaseLabelName(t.labelName),
    userId: t.userId,
    genre: t.genre,
    mood: t.mood || "",
    shortDescription: t.shortDescription ?? "",
    lyricsText: t.lyricsText ?? "",
    musicAuthor: t.musicAuthor ?? "",
    lyricsAuthor: t.lyricsAuthor ?? "",
    backingAuthor: t.backingAuthor ?? "",
    tiktokSoundStartSec:
      t.tiktokSoundStartSec == null || !Number.isFinite(Number(t.tiktokSoundStartSec))
        ? null
        : Math.trunc(Number(t.tiktokSoundStartSec)),
    musicRights: t.musicRights ?? "",
    musicAiService: t.musicAiService ?? "",
    lyricsRights: t.lyricsRights ?? "",
    performanceRights: t.performanceRights ?? "",
    isInstrumental: t.isInstrumental,
    status: t.status,
    releaseDate: toReleaseDateYyyyMmDd(t.releaseDate) ?? "",
    streamingScope: t.streamingScope,
    transferFromOtherDistributor: Boolean(t.transferFromOtherDistributor),
    catalogNumber: t.catalogNumber ?? "",
    upc: t.upc ?? "",
    isrc: t.isrc ?? "",
    previousDistributor: t.previousDistributor ?? "",
    originalReleaseDate: (() => {
      const raw = t.originalReleaseDate
      if (!raw) return ""
      if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10)
      const d = new Date(raw)
      return Number.isNaN(d.getTime()) ? "" : format(d, "yyyy-MM-dd")
    })(),
    moderationNote: t.moderationNote ?? "",
    aiAnalysisText: t.aiAnalysisText ?? "",
    albumId: t.albumId ?? "__none__",
    platformLinks: { ...(t.platformLinks ?? {}) },
    smartlinkSlug: t.smartlinkSlug ?? "",
  }
}

export function uploadDraftMediaEditable(d: UploadDraft): boolean {
  return d.status === "collecting" || d.status === "awaiting_payment" || d.status === "paid"
}

export function transferDistributorValidationError(d: TrackDraft): string | null {
  if (!d.transferFromOtherDistributor) return null
  if (!d.previousDistributor.trim() || d.previousDistributor.trim().length < 2) {
    return "При переносе с другого дистрибьютора укажите предыдущего дистрибьютора"
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.originalReleaseDate.trim())) {
    return "При переносе с другого дистрибьютора укажите оригинальную дату релиза"
  }
  return null
}

export function uploadDraftToTrackDraft(d: UploadDraft): TrackDraft {
  const p = d.payload
  const genreRaw = `${p.genre ?? ""}`.trim()
  const genre =
    genreRaw && GENRES.includes(genreRaw as (typeof GENRES)[number])
      ? genreRaw
      : genreRaw || "Other"
  let releaseDateStr = ""
  const rd = p.releaseDate
  if (typeof rd === "string" && /^\d{4}-\d{2}-\d{2}/.test(rd)) {
    releaseDateStr = rd.slice(0, 10)
  }
  return {
    trackName: `${p.trackName ?? ""}`.trim(),
    artistName: `${p.artistName ?? ""}`.trim(),
    labelName: getReleaseLabelName(p.labelName),
    userId: d.userId,
    genre,
    mood: `${p.mood ?? ""}`.trim(),
    shortDescription: `${p.shortDescription ?? ""}`,
    lyricsText: `${p.lyricsText ?? ""}`,
    musicAuthor: `${p.musicAuthor ?? ""}`,
    lyricsAuthor: `${p.lyricsAuthor ?? ""}`,
    backingAuthor: `${p.backingAuthor ?? ""}`,
    tiktokSoundStartSec:
      typeof p.tiktokSoundStartSec === "number" && Number.isFinite(p.tiktokSoundStartSec)
        ? Math.trunc(p.tiktokSoundStartSec)
        : typeof p.tiktokSoundStartSec === "string" && `${p.tiktokSoundStartSec}`.trim() !== ""
          ? Math.trunc(Number(p.tiktokSoundStartSec))
          : null,
    musicRights: `${p.musicRights ?? ""}`,
    musicAiService: `${p.musicAiService ?? ""}`,
    lyricsRights: `${p.lyricsRights ?? ""}`,
    performanceRights: `${p.performanceRights ?? ""}`,
    isInstrumental: Boolean(p.isInstrumental),
    status: "on_moderation",
    releaseDate: releaseDateStr,
    streamingScope: normalizeStreamingScope(p.streamingScope),
    transferFromOtherDistributor: Boolean(p.transferFromOtherDistributor),
    catalogNumber: "",
    upc: `${p.transferUpc ?? ""}`,
    isrc: `${p.transferIsrc ?? ""}`,
    previousDistributor: `${p.previousDistributor ?? ""}`,
    originalReleaseDate:
      typeof p.originalReleaseDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(p.originalReleaseDate)
        ? p.originalReleaseDate.slice(0, 10)
        : "",
    moderationNote: "",
    aiAnalysisText: "",
    albumId: d.albumId ?? "__none__",
    platformLinks: {},
    smartlinkSlug: "",
  }
}

export function buildUploadDraftPayloadFromEditor(draft: UploadDraft, d: TrackDraft): UploadDraftPayload {
  const prev = draft.payload
  const genreTrim = d.genre.trim()
  return {
    ...prev,
    trackName: d.trackName.trim(),
    artistName: d.artistName.trim(),
    labelName: d.labelName.trim() || undefined,
    genre: genreTrim || prev.genre || "Other",
    mood: d.mood.trim() || prev.mood,
    shortDescription: d.shortDescription,
    lyricsText: d.lyricsText,
    lyricsAuthor: d.lyricsAuthor,
    musicAuthor: d.musicAuthor,
    backingAuthor: d.backingAuthor,
    tiktokSoundStartSec: d.tiktokSoundStartSec,
    musicRights: d.musicRights,
    musicAiService: d.musicAiService,
    lyricsRights: d.lyricsRights,
    performanceRights: d.performanceRights,
    isInstrumental: d.isInstrumental,
    releaseDate: d.releaseDate.trim() === "" ? undefined : d.releaseDate.trim(),
    streamingScope: normalizeStreamingScope(d.streamingScope),
    requestAiCover: prev.requestAiCover,
    transferFromOtherDistributor: d.transferFromOtherDistributor,
    transferUpc: d.upc.trim(),
    transferIsrc: d.isrc.trim(),
    previousDistributor: d.transferFromOtherDistributor
      ? d.previousDistributor.trim()
      : "",
    originalReleaseDate: d.transferFromOtherDistributor
      ? d.originalReleaseDate.trim()
      : "",
    addons: prev.addons ?? {},
  }
}
