import { findActiveImportId } from "@/lib/smartlink-slug"
import { getAlbumById, type Album } from "@/lib/albums"
import { getReleaseById, type Release } from "@/lib/releases"
import {
  generateUniqueSmartlinkSlug,
  getTrackById,
  getTracksByAlbumId,
  getTracksByReleaseId,
  type Track,
} from "@/lib/tracks"
import {
  PLATFORM_LINK_KEYS,
  normalizePlatformLinks,
  type PlatformLinks,
} from "@/lib/smartlink-platforms"
import { isReleaseSmartlinkEligible, isTrackSmartlinkPublic } from "@/lib/smartlink-track-visibility"
import {
  DEFAULT_SMARTLINK_THEME,
  parseSmartlinkTheme,
  type SmartlinkTheme,
} from "@/lib/smartlink-theme"

export type CabinetSmartlinkContext = {
  releaseId: string | null
  track: Track
  tracks: Track[]
  title: string
  artist: string
  coverUrl: string | null
  status: string
  theme: SmartlinkTheme
  platformLinks: PlatformLinks
  smartlinkSlug: string | null
  smartlinkPublic: boolean
  canEnablePromo: boolean
}

export function isTrackSmartlinkPubliclyVisible(track: Track): boolean {
  return Boolean(track.smartlinkSlug?.trim()) && isTrackSmartlinkPublic(track)
}

export function canUseReleaseSmartlink(ctx: CabinetSmartlinkContext): boolean {
  return isReleaseSmartlinkEligible(ctx.status) && isReleaseSmartlinkEligible(ctx.track.status)
}

export function canEnableTrackSmartlinkPromo(track: Track): boolean {
  return track.status !== "released" && isReleaseSmartlinkEligible(track.status)
}

function mergePlatformLinks(tracks: Track[]): PlatformLinks {
  const merged: PlatformLinks = {}
  for (const track of tracks) {
    const links = track.platformLinks
    if (!links) continue
    for (const key of PLATFORM_LINK_KEYS) {
      const url = links[key]?.trim()
      if (url && !merged[key]) merged[key] = url
    }
  }
  return merged
}

function resolveEditablePlatformLinks(primary: Track, tracks: Track[]): PlatformLinks {
  const own = normalizePlatformLinks(primary.platformLinks)
  if (PLATFORM_LINK_KEYS.some((key) => Boolean(own[key]))) return own
  return mergePlatformLinks(tracks)
}

function pickSmartlinkTrack(tracks: Track[], owner: string): Track | null {
  // При нарушении связей не показываем чужие данные и не разрешаем менять чужой трек.
  if (!tracks.length || tracks.some(track => track.userId.toLowerCase() !== owner)) return null
  const withSlug = tracks.find((t) => t.smartlinkSlug?.trim())
  if (withSlug) return withSlug
  const withLinks = tracks.find((t) =>
    PLATFORM_LINK_KEYS.some((key) => Boolean(t.platformLinks?.[key]?.trim())),
  )
  return withLinks ?? tracks[0]
}

function coverUrlFor(track: Track, releaseId: string | null): string | null {
  if (!track.coverPath?.trim()) return null
  if (releaseId) return `/api/cabinet/releases/${releaseId}/cover`
  if (track.releaseId) return `/api/cabinet/releases/${track.releaseId}/cover`
  return `/api/cabinet/uploads/cover/${track.id}`
}

async function fromRelease(release: Release, email: string) {
  if (release.userId.toLowerCase() !== email) return null
  const tracks = await getTracksByReleaseId(release.id)
  const track = pickSmartlinkTrack(tracks, email)
  if (!track) return null
  return {
    releaseId: release.id,
    track,
    tracks,
    title: release.title || track.trackName,
    artist: release.artistName || track.artistName,
    coverUrl: release.coverPath
      ? `/api/cabinet/releases/${release.id}/cover`
      : coverUrlFor(track, release.id),
    status: release.status,
    theme: parseSmartlinkTheme(track.smartlinkTheme ?? DEFAULT_SMARTLINK_THEME),
    platformLinks: resolveEditablePlatformLinks(track, tracks),
    smartlinkSlug: track.smartlinkSlug?.trim() || null,
    smartlinkPublic: track.smartlinkPublic === true,
    canEnablePromo: canEnableTrackSmartlinkPromo(track),
  }
}

async function fromAlbum(album: Album, email: string) {
  if (album.userId.toLowerCase() !== email) return null
  const albumTracks = (await getTracksByAlbumId(album.id)).sort(
    (a, b) => (a.trackOrder ?? 0) - (b.trackOrder ?? 0) || a.id.localeCompare(b.id),
  )
  const track = pickSmartlinkTrack(albumTracks, email)
  if (!track) return null
  const releaseId = track.releaseId ?? null
  if (releaseId) {
    const release = await getReleaseById(releaseId)
    if (release) return fromRelease(release, email)
  }
  return {
    releaseId,
    track,
    tracks: albumTracks,
    title: album.title?.trim() || track.trackName,
    artist: album.artistName?.trim() || track.artistName,
    coverUrl: coverUrlFor(track, releaseId),
    status: track.status,
    theme: parseSmartlinkTheme(track.smartlinkTheme ?? DEFAULT_SMARTLINK_THEME),
    platformLinks: resolveEditablePlatformLinks(track, albumTracks),
    smartlinkSlug: track.smartlinkSlug?.trim() || null,
    smartlinkPublic: track.smartlinkPublic === true,
    canEnablePromo: canEnableTrackSmartlinkPromo(track),
  }
}

export async function resolveCabinetSmartlinkContext(
  id: string,
  userEmail: string,
): Promise<CabinetSmartlinkContext | null> {
  const email = userEmail.toLowerCase()
  const release = await getReleaseById(id)
  if (release) return fromRelease(release, email)
  const album = await getAlbumById(id)
  if (album) return fromAlbum(album, email)
  const single = await getTrackById(id)
  if (!single || single.userId.toLowerCase() !== email) return null

  // По идентификатору любого трека открывается тот же редактор всего релиза.
  if (single.releaseId) {
    const parent = await getReleaseById(single.releaseId)
    if (parent) return fromRelease(parent, email)
  }
  if (single.albumId) {
    const parent = await getAlbumById(single.albumId)
    if (parent) return fromAlbum(parent, email)
  }
  const tracks = single.releaseId ? await getTracksByReleaseId(single.releaseId) : [single]
  const track = pickSmartlinkTrack(tracks, email)
  if (!track) return null
  const releaseId = track.releaseId ?? single.releaseId ?? null
  return {
    releaseId,
    track,
    tracks,
    title: track.trackName,
    artist: track.artistName,
    coverUrl: coverUrlFor(track, releaseId),
    status: track.status,
    theme: parseSmartlinkTheme(track.smartlinkTheme ?? DEFAULT_SMARTLINK_THEME),
    platformLinks: resolveEditablePlatformLinks(track, tracks),
    smartlinkSlug: track.smartlinkSlug?.trim() || null,
    smartlinkPublic: track.smartlinkPublic === true,
    canEnablePromo: canEnableTrackSmartlinkPromo(track),
  }
}

/** Старый импорт имеет свою статистику. Не создаём второй адрес вместо него. */
export async function existingImportedSmartlink(ctx: CabinetSmartlinkContext): Promise<string | null> {
  return ctx.smartlinkSlug ? null : findActiveImportId(ctx.track)
}

export async function ensureSmartlinkSlugOnTrack(track: Track): Promise<string> {
  const existing = track.smartlinkSlug?.trim()
  if (existing) return existing
  return generateUniqueSmartlinkSlug()
}
