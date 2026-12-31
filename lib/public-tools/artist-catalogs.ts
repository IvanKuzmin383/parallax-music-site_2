import { getSpotifyAccessToken } from "@/lib/resolve-platform-links"
import { normalizeArtistInput, type ArtistProfile, type Catalog } from "./artist-names"

const LIMIT = 50
const TIMEOUT_MS = 6_000
const profileBase: Record<Catalog, string> = {
  apple: "https://music.apple.com/ru/artist/",
  yandex: "https://music.yandex.ru/artist/",
  spotify: "https://open.spotify.com/artist/",
}

// Наличие ключей у других сервисов кабинета не разрешает публичный поиск.
export function enabledCatalogs(): Catalog[] {
  const catalogs: Catalog[] = ["apple"]
  if (process.env.ARTIST_CHECK_YANDEX_APPROVED === "true") catalogs.push("yandex")
  if (
    process.env.ARTIST_CHECK_SPOTIFY_APPROVED === "true" &&
    process.env.SPOTIFY_CLIENT_ID?.trim() &&
    process.env.SPOTIFY_CLIENT_SECRET?.trim()
  ) catalogs.push("spotify")
  return catalogs
}

function invalid(): never {
  throw new Error("Некорректный ответ каталога")
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid()
  return value as Record<string, unknown>
}

async function request(endpoint: string, params: Record<string, string>, token?: string) {
  const url = new URL(endpoint)
  url.search = new URLSearchParams(params).toString()
  const headers: Record<string, string> = { Accept: "application/json" }
  if (token) headers.Authorization = "Bearer " + token
  try {
    const response = await fetch(url.href, {
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) throw new Error()
    const body = object(await response.json())
    if (body.error || body.errorMessage) invalid()
    return body
  } catch {
    // Не передаём наружу текст запроса, данные авторизации и тело ответа.
    throw new Error("Каталог недоступен")
  }
}

function profile(catalog: Catalog, row: unknown): ArtistProfile {
  const data = object(row)
  const name = catalog === "apple" ? data.artistName : data.name
  const rawId = catalog === "apple" ? data.artistId : data.id
  if (typeof name !== "string" || !name.trim() || name.length > 512) invalid()
  const id = typeof rawId === "string" ? rawId : Number.isSafeInteger(rawId) ? String(rawId) : ""
  if (catalog === "spotify") {
    if (typeof rawId !== "string" || !/^[a-zA-Z0-9]{1,64}$/.test(id)) invalid()
  } else if (!/^[1-9]\d{0,19}$/.test(id)) invalid()
  // Не доверяем ссылкам и произвольным полям из внешнего ответа.
  return { id, name: name.trim(), url: profileBase[catalog] + id }
}

export async function searchArtists(
  catalog: Catalog,
  term: string,
): Promise<{ profiles: ArtistProfile[]; truncated: boolean }> {
  if (!enabledCatalogs().includes(catalog)) throw new Error("Каталог отключён")
  const query = normalizeArtistInput(term)
  if (!query) throw new Error("Укажите псевдоним")

  let results: unknown
  let total: unknown
  let hasNext = false
  if (catalog === "apple") {
    const body = await request("https://itunes.apple.com/search", {
      term: query, country: "RU", media: "music", entity: "musicArtist", attribute: "artistTerm", limit: String(LIMIT),
    })
    results = body.results
    total = body.resultCount
    // Apple сообщает только размер ответа, количество всех совпадений неизвестно.
    if (!Array.isArray(results) || results.length !== total) invalid()
    hasNext = total === LIMIT
  } else if (catalog === "yandex") {
    const body = await request("https://api.music.yandex.net/search", {
      text: query, type: "artist", page: "0",
    })
    const artists = object(object(body.result).artists)
    results = artists.results
    total = artists.total
  } else {
    const token = await getSpotifyAccessToken()
    if (!token) throw new Error("Авторизация каталога недоступна")
    const body = await request("https://api.spotify.com/v1/search", {
      q: query, type: "artist", market: "US", limit: String(LIMIT),
    }, token)
    const artists = object(body.artists)
    results = artists.items
    total = artists.total
    hasNext = Boolean(artists.next)
  }
  if (!Array.isArray(results) || typeof total !== "number" || !Number.isSafeInteger(total) || total < results.length) invalid()
  if (total > 0 && !results.length) invalid()
  const unique = new Map<string, ArtistProfile>()
  for (const row of results.slice(0, LIMIT)) {
    const artist = profile(catalog, row)
    unique.set(artist.id, artist)
  }
  return { profiles: [...unique.values()], truncated: hasNext || total > results.length || results.length > LIMIT }
}
