import type { PlatformLinkKey } from "@/lib/smartlink-platforms"

export const ARTIST_ACCESS_SLUG = "kak-sozdat-kartochku-artista-v-yandeks-muzyke-i-drugih-servisah"
export const ARTIST_ACCOUNTS_ID = "artist-accounts"

// Один набор постоянных якорей для оглавления, карточки релиза и уведомлений.
export const ARTIST_ACCOUNTS = [
  { key: "yandex", name: "Яндекс Музыка", anchor: "yandex-music" },
  { key: "vk", name: "VK Музыка", anchor: "vk-music" },
  { key: "sberzvuk", name: "Звук", anchor: "zvuk" },
  { key: "appleMusic", name: "Apple Music", anchor: "apple-music" },
  { key: "spotify", name: "Spotify", anchor: "spotify" },
] as const satisfies readonly { key: PlatformLinkKey; name: string; anchor: string }[]

export function artistAccessHref(anchor: (typeof ARTIST_ACCOUNTS)[number]["anchor"]) {
  return `/blog/${ARTIST_ACCESS_SLUG}#${anchor}`
}

export function hasArtistAccessLinks(href?: string | null) {
  return href?.startsWith("/cabinet/distribution/music/") && href.endsWith("#" + ARTIST_ACCOUNTS_ID)
}
