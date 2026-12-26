import type { ArtistProfile, Catalog, MatchKind } from "./artist-names"
import { matchArtist } from "./artist-names"

export const catalogs = ["apple", "yandex", "spotify"] as const satisfies readonly Catalog[]
export type ArtistMatch = ArtistProfile & { kind: MatchKind }
export type SearchReport = {
  matches: ArtistMatch[]
  checked: number
  limited: boolean
  truncated: boolean
}

export function searchLink(catalog: Catalog, term: string) {
  const q = encodeURIComponent(term)
  switch (catalog) {
    case "apple": return "https://music.apple.com/ru/search?term=" + q
    case "yandex": return "https://music.yandex.ru/search?text=" + q
    case "spotify": return "https://open.spotify.com/search/" + (q === "." || q === ".." ? "" : q + "/artists")
  }
}

type Page = { profiles: ArtistProfile[]; truncated: boolean }
type Search = (catalog: Catalog, term: string) => Promise<Page>
const ranks = { exact: 0, variant: 1, similar: 2 }

function admit(bucket: number[], now: number, max: number) {
  while (bucket.length && bucket[0] <= now - 60_000) bucket.shift()
  if (bucket.length >= max) return false
  bucket.push(now)
  return true
}

// Process-local quotas. Limit outbound calls separately, including spelling variants.
// Keep only successful Apple pages briefly. The other catalogs only share in-flight calls.
export function createArtistSearch(search: Search, now = Date.now) {
  const clients = new Map<string, number[]>()
  const upstream: Record<Catalog, number[]> = { apple: [], yandex: [], spotify: [] }
  const pending = new Map<string, Promise<Page>>()
  const cache = new Map<string, { expires: number; data: Page }>()

  function allow(ip: string) {
    const time = now()
    for (const [key, times] of clients) {
      if (times[times.length - 1] <= time - 60_000) clients.delete(key)
    }
    const bucket = clients.get(ip) ?? []
    if (!bucket.length && clients.size >= 2000) return false
    clients.set(ip, bucket)
    return admit(bucket, time, 15)
  }

  function fetchPage(catalog: Catalog, term: string): Promise<Page> | null {
    const key = catalog + ":" + term.toLowerCase()
    const time = now()
    for (const [id, entry] of cache) if (entry.expires <= time) cache.delete(id)
    const cached = cache.get(key)
    if (cached) return Promise.resolve(cached.data)
    const current = pending.get(key)
    if (current) return current
    if (!admit(upstream[catalog], time, 16)) return null
    const task = search(catalog, term).then((data) => {
      if (catalog === "apple") cache.set(key, { data, expires: now() + 180_000 })
      return data
    }).finally(() => pending.delete(key))
    pending.set(key, task)
    return task
  }

  async function check(catalog: Catalog, terms: string[]): Promise<SearchReport> {
    let limited = false, truncated = false, checked = 0
    const found = new Map<string, ArtistMatch>()
    const pages = await Promise.allSettled(terms.map((term) => fetchPage(catalog, term)))
    for (const result of pages) {
      if (result.status === "rejected") continue
      if (!result.value) {
        limited = true
        continue
      }
      checked++
      truncated ||= result.value.truncated
      for (const profile of result.value.profiles) {
        const kind = matchArtist(terms[0], terms, profile.name)
        if (!kind) continue
        const seen = found.get(profile.id)
        if (!seen || ranks[seen.kind] > ranks[kind]) found.set(profile.id, { ...profile, kind })
      }
    }
    const matches = [...found.values()].sort((a, b) => ranks[a.kind] - ranks[b.kind])
    return { checked, limited, truncated, matches }
  }

  return { allow, check }
}
