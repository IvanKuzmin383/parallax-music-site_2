import { getReleasedAlbumBySmartlinkSlug } from "@/lib/albums"
import { getReleaseById } from "@/lib/releases"
import { getSmartlinkBySlug, isToolsSmartlinkPublished } from "@/lib/cabinet-smartlinks"
import type { PlatformLinks } from "@/lib/smartlink-platforms"
import {
  DEFAULT_SMARTLINK_THEME,
  parseSmartlinkTheme,
  type SmartlinkTheme,
} from "@/lib/smartlink-theme"
import { getTrackBySmartlinkSlug, type Track } from "@/lib/tracks"
import { standalonePreviewInput, type PreviewInput } from "@/lib/smartlink-preview-audio"
import { isReleaseSmartlinkEligible, isTrackSmartlinkPublic, SMARTLINK_SLUG_REGEX } from "@/lib/smartlink-track-visibility"

export { SMARTLINK_PROMO_TRACK_STATUSES, SMARTLINK_SLUG_REGEX } from "@/lib/smartlink-track-visibility"

export function smartlinkOgImagePath(slug: string): string {
  return `/s/${slug}/opengraph-image`
}

export type PublicSmartlinkSource = "track" | "standalone" | "album"

export type PublicSmartlink = {
  source: PublicSmartlinkSource
  id: string
  slug: string
  title: string
  artistName: string
  coverPath: string
  preview: PreviewInput | null
  platformLinks: PlatformLinks
  theme: SmartlinkTheme
  /** Для кэша OG */
  cacheKey: string
}

/** Публичный трек-смартлинк: released или promo-флаг на подходящем статусе. */
export async function getReleasedSmartlinkTrack(slug: string): Promise<Track | null> {
  if (!SMARTLINK_SLUG_REGEX.test(slug)) return null
  try {
    const track = await getTrackBySmartlinkSlug(slug)
    if (!track || !isTrackSmartlinkPublic(track)) return null
    if (track.releaseId) {
      const release = await getReleaseById(track.releaseId)
      if (!release || release.userId.toLowerCase() !== track.userId.toLowerCase() ||
          !isReleaseSmartlinkEligible(release.status)) return null
      // У альбома адрес и MP3 хранятся на треке, заголовок совпадает с редактором релиза.
      return {
        ...track,
        trackName: release.title.trim() || track.trackName,
        artistName: release.artistName.trim() || track.artistName,
      }
    }
    return track
  } catch (error) {
    console.error("[smartlink] getReleasedSmartlinkTrack error:", error)
    return null
  }
}

/** Сохраняем приоритет активных standalone и публичных треков перед историческим альбомом. */
export async function getPublicSmartlink(slug: string): Promise<PublicSmartlink | null> {
  if (!SMARTLINK_SLUG_REGEX.test(slug)) return null

  try {
    const standalone = await getSmartlinkBySlug(slug)
    if (standalone?.coverPath?.trim() && await isToolsSmartlinkPublished(standalone)) {
      return {
        source: "standalone",
        id: standalone.id,
        slug: standalone.slug,
        title: standalone.title,
        artistName: standalone.artistName,
        coverPath: standalone.coverPath,
        preview: standalone.theme.previewAudioEnabled ? await standalonePreviewInput(standalone) : null,
        platformLinks: standalone.platformLinks,
        theme: standalone.theme,
        cacheKey: `sl-${standalone.id}`,
      }
    }

    const track = await getReleasedSmartlinkTrack(slug)
    if (track?.smartlinkSlug?.trim()) {
      const theme = parseSmartlinkTheme(track.smartlinkTheme ?? DEFAULT_SMARTLINK_THEME)
      return {
        source: "track",
        id: track.id,
        slug: track.smartlinkSlug,
        title: track.trackName,
        artistName: track.artistName,
        coverPath: track.coverPath,
        preview: theme.previewAudioEnabled
          ? { trackId: "tr-" + track.id, sourceWavPath: track.audioPath, startSec: theme.previewAudioStartSec }
          : null,
        platformLinks: track.platformLinks ?? {},
        theme,
        cacheKey: `tr-${track.id}`,
      }
    }

    const album = await getReleasedAlbumBySmartlinkSlug(slug)
    if (!album) return null
    return {
      ...album,
      source: "album",
      slug,
      preview: null,
      theme: DEFAULT_SMARTLINK_THEME,
      cacheKey: `al-${album.id}`,
    }
  } catch (error) {
    console.error("[smartlink] getPublicSmartlink error:", error)
    return null
  }
}
