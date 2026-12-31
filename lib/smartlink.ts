import { getReleasedAlbumBySmartlinkSlug } from "@/lib/albums"
import { getSmartlinkBySlug, isSmartlinkPubliclyActive } from "@/lib/cabinet-smartlinks"
import type { PlatformLinks } from "@/lib/smartlink-platforms"
import {
  DEFAULT_SMARTLINK_THEME,
  parseSmartlinkTheme,
  type SmartlinkTheme,
} from "@/lib/smartlink-theme"
import { getTrackBySmartlinkSlug, type Track } from "@/lib/tracks"
import { standalonePreviewInput, type PreviewInput } from "@/lib/smartlink-preview-audio"
import { isTrackSmartlinkPublic, SMARTLINK_SLUG_REGEX } from "@/lib/smartlink-track-visibility"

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
    if (standalone && isSmartlinkPubliclyActive(standalone) && standalone.coverPath?.trim()) {
      return {
        source: "standalone",
        id: standalone.id,
        slug: standalone.slug,
        title: standalone.title,
        artistName: standalone.artistName,
        coverPath: standalone.coverPath,
        preview: standalone.theme.previewAudioEnabled ? standalonePreviewInput(standalone) : null,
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
