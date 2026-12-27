import type { ReleaseView } from "./types"
import {
  mapAlbumTracksToRelease,
  mapReleaseEntityToView,
  mapTrackToRelease,
} from "./adapters/map-track-to-release"
import type { Track } from "@/lib/tracks"
import type { Release } from "@/lib/releases"
import type { Album } from "@/lib/albums"

export type ReleaseLibrary = {
  tracks: Track[]
  releases: ReleaseView[]
  inProgressCount: number
}

export const EMPTY_LIBRARY: ReleaseLibrary = { tracks: [], releases: [], inProgressCount: 0 }

export async function loadReleaseLibrary(
  owner: string,
  signal: AbortSignal,
  request: typeof fetch = fetch
): Promise<ReleaseLibrary> {
  const account = owner.trim().toLowerCase()
  if (!account) return EMPTY_LIBRARY

  async function list<T extends { userId: string }>(resource: "tracks" | "releases" | "albums") {
    const response = await request(`/api/cabinet/${resource}`, {
      credentials: "include",
      cache: "no-store",
      signal,
    })
    if (!response.ok) throw new Error("Не удалось загрузить каталог релизов")
    const data = (await response.json()) as Record<string, T[]>
    const rows = data[resource]
    // Между запросами в другой вкладке могла смениться сессия.
    if (!Array.isArray(rows) || rows.some((row) => row.userId?.trim().toLowerCase() !== account)) {
      throw new Error("Данные релизов не соответствуют текущей сессии")
    }
    return rows
  }

  const [allTracks, allReleases, albums] = await Promise.all([
    list<Track>("tracks"),
    list<Release>("releases"),
    list<Album>("albums"),
  ])
  signal.throwIfAborted()
  const albumsById = new Map(albums.map((album) => [album.id, album]))
  const tracksByReleaseId = new Map<string, Track[]>()
  const tracksByAlbumId = new Map<string, Track[]>()
  for (const track of allTracks) {
    if (track.releaseId) {
      const list = tracksByReleaseId.get(track.releaseId) ?? []
      list.push(track)
      tracksByReleaseId.set(track.releaseId, list)
    }
    if (track.albumId) {
      const list = tracksByAlbumId.get(track.albumId) ?? []
      list.push(track)
      tracksByAlbumId.set(track.albumId, list)
    }
  }

  /** Одна карточка на сущность релиза (сингл или альбом). */
  const releaseViews: ReleaseView[] = allReleases.map((r) =>
    mapReleaseEntityToView(r, tracksByReleaseId.get(r.id) ?? [])
  )

  const coveredReleaseIds = new Set(releaseViews.map((r) => r.id))
  const coveredAlbumIds = new Set(
    allReleases.map((r) => r.albumId).filter((id): id is string => Boolean(id))
  )

  /** Альбомы без строки в releases (старые загрузки). */
  const albumViews: ReleaseView[] = []
  for (const [albumId, albumTracks] of tracksByAlbumId) {
    if (coveredAlbumIds.has(albumId)) continue
    const visible = albumTracks.filter(
      (t) => !(t.releaseId && coveredReleaseIds.has(t.releaseId)) && t.status !== "draft"
    )
    if (visible.length === 0) continue
    coveredAlbumIds.add(albumId)
    albumViews.push(mapAlbumTracksToRelease(albumId, visible, albumsById.get(albumId)))
  }

  /** Синглы-треки без release/album - legacy. */
  const singleViews: ReleaseView[] = []
  for (const track of allTracks) {
    if (track.status === "draft") continue
    if (track.releaseId && coveredReleaseIds.has(track.releaseId)) continue
    if (track.albumId && coveredAlbumIds.has(track.albumId)) continue
    singleViews.push(mapTrackToRelease(track, 1))
  }

  const releases = [...releaseViews, ...albumViews, ...singleViews].sort((a, b) => {
    const da = a.releaseDate ?? a.title
    const db = b.releaseDate ?? b.title
    return db.localeCompare(da)
  })

  const inProgressCount = releases.filter(
    (r) =>
      r.kind === "draft" ||
      r.status.includes("модерац") ||
      r.status.includes("Ожидает") ||
      r.status.includes("Черновик")
  ).length

  return { tracks: allTracks, releases, inProgressCount }
}
