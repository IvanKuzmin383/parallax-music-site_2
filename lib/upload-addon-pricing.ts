import type { UploadDraftPayload } from "./upload-drafts"
import { TRACK_COVER_PRICE_RUB } from "./track-cover-pricing"
import { getVerticalVideoUnitPrice } from "./vertical-video-pricing"
import { AI_MASTERING_PRICE_RUB, MAX_AI_MASTERING_TRACKS } from "./ai-mastering-pricing"
import { YANDEX_VIDEOSHOT_PRICE_RUB } from "./yandex-videoshot-pricing"
import { YANDEX_VIDEOSHOT_CREATION_PRICE_RUB } from "./yandex-videoshot-creation-pricing"
import { YANDEX_VIDEOAVATAR_PRICE_RUB } from "./yandex-videoavatar-pricing"
import { SPOTIFY_VIDEOSHOT_PRICE_RUB } from "./spotify-videoshot-pricing"
import { LYRICS_SYNC_PRICE_RUB } from "./lyrics-sync-pricing"

export interface UploadAddonBundleItem {
  type:
    | "track_cover"
    | "vertical_video"
    | "ai_mastering"
    | "yandex_videoshot"
    | "yandex_videoshot_creation"
    | "yandex_videoavatar"
    | "spotify_videoshot"
    | "lyrics_sync"
  quantity: number
}

/** Не считать `addons.trackCover` дважды, если сингл уже заказал AI через `requestAiCover`. */
export function payloadForUploadDraftPricing(payload: UploadDraftPayload): UploadDraftPayload {
  if (Boolean(payload.requestAiCover) && payload.addons?.trackCover?.enabled) {
    return {
      ...payload,
      addons: {
        ...payload.addons,
        trackCover: {
          ...payload.addons.trackCover,
          enabled: false,
        },
      },
    }
  }
  return payload
}

/** Состав платных услуг черновика с учётом заказа обложки через requestAiCover. */
export function addonBundleItemsFromUploadDraftPayload(payload: UploadDraftPayload): UploadAddonBundleItem[] {
  const priced = payloadForUploadDraftPricing(payload)
  const items: UploadAddonBundleItem[] = []
  if (priced.addons?.trackCover?.enabled) items.push({ type: "track_cover", quantity: 1 })
  if (priced.addons?.verticalVideo?.enabled) {
    items.push({ type: "vertical_video", quantity: Number(priced.addons.verticalVideo.videosCount ?? 0) })
  }
  if (priced.addons?.aiMastering?.enabled) {
    items.push({ type: "ai_mastering", quantity: Number(priced.addons.aiMastering.tracksCount ?? 0) })
  }
  if (priced.addons?.yandexVideoshot?.enabled) items.push({ type: "yandex_videoshot", quantity: 1 })
  if (priced.addons?.yandexVideoshotCreation?.enabled) {
    items.push({ type: "yandex_videoshot_creation", quantity: 1 })
  }
  if (priced.addons?.spotifyVideoshot?.enabled) items.push({ type: "spotify_videoshot", quantity: 1 })
  if (priced.addons?.lyricsSync?.enabled) {
    items.push({
      type: "lyrics_sync",
      quantity: Math.max(1, Number(priced.addons.lyricsSync.tracksCount ?? 1)),
    })
  }
  if (Boolean(priced.requestAiCover) && !items.some((i) => i.type === "track_cover")) {
    items.push({ type: "track_cover", quantity: 1 })
  }
  return items
}

/** Если цены из админки не переданы, используем цены по умолчанию. */
export function calculateUploadAddonBundleAmount(
  items: UploadAddonBundleItem[],
  prices?: Partial<
    Record<
      | "track_cover"
      | "ai_mastering"
      | "yandex_videoshot"
      | "yandex_videoshot_creation"
      | "yandex_videoavatar"
      | "spotify_videoshot"
      | "lyrics_sync",
      number
    >
  >
): { totalRub: number; aiMasteringTracksCount: number } {
  const trackCover = prices?.track_cover ?? TRACK_COVER_PRICE_RUB
  const aiMastering = prices?.ai_mastering ?? AI_MASTERING_PRICE_RUB
  const yandexVideoshot = prices?.yandex_videoshot ?? YANDEX_VIDEOSHOT_PRICE_RUB
  const yandexVideoshotCreation =
    prices?.yandex_videoshot_creation ?? YANDEX_VIDEOSHOT_CREATION_PRICE_RUB
  const yandexVideoavatar = prices?.yandex_videoavatar ?? YANDEX_VIDEOAVATAR_PRICE_RUB
  const spotifyVideoshot = prices?.spotify_videoshot ?? SPOTIFY_VIDEOSHOT_PRICE_RUB
  const lyricsSync = prices?.lyrics_sync ?? LYRICS_SYNC_PRICE_RUB

  let totalRub = 0
  let aiMasteringTracksCount = 0
  for (const item of items) {
    if (!item || item.quantity <= 0) continue
    if (item.type === "track_cover") {
      totalRub += trackCover
      continue
    }
    if (item.type === "vertical_video") {
      totalRub += getVerticalVideoUnitPrice(item.quantity) * item.quantity
      continue
    }
    if (item.type === "ai_mastering") {
      const bounded = Math.min(item.quantity, MAX_AI_MASTERING_TRACKS)
      aiMasteringTracksCount += bounded
      totalRub += aiMastering * bounded
      continue
    }
    if (item.type === "yandex_videoshot") {
      totalRub += yandexVideoshot * item.quantity
      continue
    }
    if (item.type === "yandex_videoshot_creation") {
      totalRub += yandexVideoshotCreation * item.quantity
      continue
    }
    if (item.type === "yandex_videoavatar") {
      totalRub += yandexVideoavatar * item.quantity
      continue
    }
    if (item.type === "spotify_videoshot") {
      totalRub += spotifyVideoshot * item.quantity
      continue
    }
    if (item.type === "lyrics_sync") {
      totalRub += lyricsSync * item.quantity
    }
  }
  return { totalRub, aiMasteringTracksCount }
}
