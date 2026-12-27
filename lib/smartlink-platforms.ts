export const SMARTLINK_PLATFORMS = [
  { key: "spotify", label: "Spotify" },
  { key: "appleMusic", label: "Apple Music" },
  { key: "deezer", label: "Deezer" },
  { key: "yandex", label: "Яндекс.Музыка" },
  { key: "youtubeMusic", label: "YouTube Music" },
  { key: "vk", label: "VK Музыка" },
  { key: "sberzvuk", label: "Звук" },
  { key: "kion", label: "МТС КИОН" },
  { key: "amazonMusic", label: "Amazon Music" },
  { key: "odnoklassniki", label: "Одноклассники" },
  { key: "tidal", label: "TIDAL" },
  { key: "soundcloud", label: "SoundCloud" },
  { key: "wink", label: "Wink Музыка" },
  { key: "other", label: "Другое" },
] as const

export type PlatformLinkKey = (typeof SMARTLINK_PLATFORMS)[number]["key"]

export type PlatformLinks = Partial<Record<PlatformLinkKey, string>>

export const PLATFORM_LINK_KEYS = SMARTLINK_PLATFORMS.map((p) => p.key) as PlatformLinkKey[]

/** Официальные / фирменные иконки площадок в public/platforms. */
export const PLATFORM_ICON_SRC: Record<PlatformLinkKey, string> = {
  spotify: "/platforms/spotify.svg?v=3",
  appleMusic: "/platforms/apple-music.svg?v=3",
  deezer: "/platforms/deezer.svg?v=2",
  yandex: "/platforms/yandex.svg?v=3",
  youtubeMusic: "/platforms/youtube-music.svg?v=3",
  vk: "/platforms/vk.svg?v=3",
  sberzvuk: "/platforms/sberzvuk.svg",
  kion: "/platforms/kion.svg?v=3",
  amazonMusic: "/platforms/amazon-music.svg?v=3",
  odnoklassniki: "/platforms/odnoklassniki.svg?v=3",
  tidal: "/platforms/tidal.svg?v=3",
  soundcloud: "/platforms/soundcloud.svg?v=3",
  wink: "/platforms/wink.svg?v=3",
  other: "/platforms/other.svg?v=3",
}

/** Фирменные цвета кнопок (шаблон "Скитлс" и т.п.). */
export const PLATFORM_BRAND_COLOR: Record<PlatformLinkKey, string> = {
  spotify: "#1DB954",
  appleMusic: "#FA243C",
  deezer: "#A238FF",
  yandex: "#FFCC00",
  youtubeMusic: "#FF0000",
  vk: "#0077FF",
  sberzvuk: "#111111",
  kion: "#E31E24",
  amazonMusic: "#25D1DA",
  odnoklassniki: "#EE8208",
  tidal: "#111111",
  soundcloud: "#FF5500",
  wink: "#E6007E",
  other: "#6B7280",
}

export function platformBrandColor(key: string, fallback = "#6B7280"): string {
  if (isPlatformLinkKey(key)) return PLATFORM_BRAND_COLOR[key]
  return fallback
}

export function isPlatformLinkKey(value: unknown): value is PlatformLinkKey {
  return typeof value === "string" && (PLATFORM_LINK_KEYS as readonly string[]).includes(value)
}

export function platformLabel(key: PlatformLinkKey, otherLabel?: string | null): string {
  if (key === "other" && otherLabel?.trim()) return otherLabel.trim()
  return SMARTLINK_PLATFORMS.find((p) => p.key === key)?.label ?? key
}

/** Общее значение для формы альбома. Нет ключа - значения различаются, "" - у всех пусто. */
export function sharedAlbumPlatformLinks(tracks: readonly { platformLinks?: PlatformLinks }[]): PlatformLinks {
  const shared: PlatformLinks = {}
  for (const key of PLATFORM_LINK_KEYS) {
    const first = tracks[0]?.platformLinks?.[key]?.trim() ?? ""
    if (tracks.every((track) => (track.platformLinks?.[key]?.trim() ?? "") === first)) {
      shared[key] = first
    }
  }
  return shared
}

/** Передаём только изменённые значения, включая явную очистку последней ссылки. */
export function changedAlbumPlatformLinks(shared: PlatformLinks, draft: PlatformLinks): PlatformLinks {
  const patch: PlatformLinks = {}
  for (const key of PLATFORM_LINK_KEYS) {
    const value = draft[key]?.trim()
    if (value !== undefined && value !== shared[key]) patch[key] = value
  }
  return patch
}

/** PATCH merge: обновляет только ключи из incoming; пустое значение - удалить ключ. */
export function mergePartialPlatformLinks(
  existing: PlatformLinks | undefined,
  incoming: Partial<PlatformLinks>,
): PlatformLinks {
  const next: PlatformLinks = { ...(existing ?? {}) }
  for (const key of PLATFORM_LINK_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(incoming, key)) continue
    const value = incoming[key]
    if (typeof value === "string" && value.trim()) {
      next[key] = value.trim()
    } else {
      delete next[key]
    }
  }
  return next
}

/** Полная замена набора ссылок (пустые ключи отбрасываются). */
export function normalizePlatformLinks(incoming: Partial<PlatformLinks> | undefined): PlatformLinks {
  const next: PlatformLinks = {}
  if (!incoming) return next
  for (const key of PLATFORM_LINK_KEYS) {
    const value = incoming[key]
    if (typeof value === "string" && value.trim()) {
      next[key] = value.trim()
    }
  }
  return next
}
