import type { Track } from "@/lib/tracks"
import type { ReleaseView } from "./types"
import { RELEASE_FILTERS, type ReleaseFilterKey } from "./release-status-filter"

export const CATALOG_PAGE_SIZE = 50
export const SUGGESTION_LIMIT = 8
export type CatalogSort = "newest" | "oldest" | "title"
export type ArtistCount = { name: string; count: number }
export type ReleaseSummary = { artistCounts: ArtistCount[]; catalogTotal: number }
export type ReleaseLibrary = ReleaseSummary & { releases: ReleaseView[]; tracks: Track[] }
export type CatalogPage = ReleaseSummary & {
  releases: ReleaseView[]
  page: number
  pageCount: number
  pageSize: number
  total: number
  counts: Record<ReleaseFilterKey, number>
  filteredArtistCounts: ArtistCount[]
}
export type CatalogOptions = {
  query?: string
  page?: number
  sort?: CatalogSort
  artists?: string[]
  filter?: ReleaseFilterKey
  suggestions?: boolean
}

export const EMPTY_LIBRARY: ReleaseLibrary = { releases: [], tracks: [], artistCounts: [], catalogTotal: 0 }

export function emptyStatusCounts() {
  return Object.fromEntries(RELEASE_FILTERS.map(({ key }) => [key, 0])) as CatalogPage["counts"]
}

export const EMPTY_PAGE: CatalogPage = {
  releases: [], page: 1, pageCount: 1, pageSize: CATALOG_PAGE_SIZE, total: 0,
  counts: emptyStatusCounts(), filteredArtistCounts: [], artistCounts: [], catalogTotal: 0,
}

export function catalogUrl(options: CatalogOptions) {
  const params = new URLSearchParams({ view: options.suggestions ? "suggest" : "catalog" })
  if (options.query?.trim()) params.set("q", options.query.trim())
  if (options.page && options.page > 1) params.set("page", String(options.page))
  if (options.sort && options.sort !== "newest") params.set("sort", options.sort)
  if (options.filter && options.filter !== "all") params.set("status", options.filter)
  for (const artist of options.artists ?? []) params.append("artist", artist)
  return "/api/cabinet/releases?" + params.toString()
}

async function readJson(url: string, signal: AbortSignal, request: typeof fetch) {
  const response = await request(url, { credentials: "include", cache: "no-store", signal })
  signal.throwIfAborted()
  if (!response.ok) throw new Error("Не удалось загрузить каталог релизов")
  const data = await response.json()
  signal.throwIfAborted()
  return data
}

function checkOwner(owner: string, actual?: string) {
  if (actual?.trim().toLowerCase() !== owner.trim().toLowerCase()) {
    throw new Error("Данные релизов не соответствуют текущей сессии")
  }
}

export async function loadCatalogPage(
  owner: string, url: string, signal: AbortSignal, request: typeof fetch = fetch
): Promise<CatalogPage> {
  if (!owner.trim()) return EMPTY_PAGE
  const data = await readJson(url, signal, request)
  checkOwner(owner, data.owner)
  if (!Array.isArray(data.releases) || !Array.isArray(data.artistCounts) || !data.counts) {
    throw new Error("Не удалось загрузить каталог релизов")
  }
  return data
}

/** Полные треки нужны редакторам и статистике. Календарю и спискам выбора достаточно кратких данных. */
export async function loadReleaseLibrary(
  owner: string, signal: AbortSignal, request: typeof fetch = fetch,
  options: { index?: boolean; tracks?: boolean } = {}
): Promise<ReleaseLibrary> {
  if (!owner.trim()) return EMPTY_LIBRARY
  const [data, trackData] = await Promise.all([
    readJson("/api/cabinet/releases?view=" + (options.index ? "index" : "projects"), signal, request),
    options.tracks ? readJson("/api/cabinet/tracks", signal, request) : { tracks: [] },
  ])
  checkOwner(owner, data.owner)
  if (!Array.isArray(data.artistCounts) || !Array.isArray(data.releases) || !Array.isArray(trackData.tracks)) {
    throw new Error("Не удалось загрузить каталог релизов")
  }
  for (const track of trackData.tracks) checkOwner(owner, track.userId)
  return {
    artistCounts: data.artistCounts, catalogTotal: data.catalogTotal,
    releases: data.releases, tracks: trackData.tracks,
  }
}
