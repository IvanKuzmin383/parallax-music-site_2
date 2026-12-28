"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { EMPTY_LIBRARY, loadReleaseLibrary, type ReleaseLibrary, type ReleaseSummary } from "../release-library"

type Resource = "projects" | "tracks" | "index"
type CabinetLibraryState = ReleaseLibrary & {
  owner: string
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  subscribe: (resource: Resource) => () => void
  publishSummary: (data: ReleaseSummary) => void
}

// На публичных страницах услуг нет сессии кабинета. Там каталог не запрашиваем.
export const CabinetReleasesContext = createContext<CabinetLibraryState>({
  ...EMPTY_LIBRARY,
  owner: "",
  loading: false,
  error: null,
  reload: async () => {},
  subscribe: () => () => {},
  publishSummary: () => {},
})

export function useCabinetReleases(resource: Resource = "projects") {
  const library = useContext(CabinetReleasesContext)
  const { subscribe } = library
  useEffect(() => subscribe(resource), [subscribe, resource])
  return library
}

/** Вызывается один раз в оболочке авторизованного кабинета. */
export function useCabinetReleaseLibrary(owner: string): CabinetLibraryState {
  // На странице каталога счётчики шапки приходят с текущей страницей в одном ответе.
  const paged = usePathname() === "/cabinet/distribution/music"
  const [readers, setReaders] = useState({ projects: 0, index: 0, tracks: 0 })
  const subscribe = useCallback((resource: Resource) => {
    const change = (delta: number) => setReaders(prev => ({ ...prev, [resource]: prev[resource] + delta }))
    change(1)
    return () => change(-1)
  }, [])
  const ready = !paged && Boolean(readers.projects || readers.index || readers.tracks)
  const index = readers.index > 0
  const tracks = readers.tracks > 0
  const [library, setLibrary] = useState<ReleaseLibrary>(EMPTY_LIBRARY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const current = useRef<AbortController | null>(null)

  const publishSummary = useCallback(({ artistCounts, catalogTotal }: ReleaseSummary) => {
    setLibrary({ ...EMPTY_LIBRARY, artistCounts, catalogTotal })
    setLoading(false)
    setError(null)
  }, [])

  const load = useCallback(async (background: boolean) => {
    if (!owner || !ready || (background && current.current)) return
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    if (!background) setLoading(true)
    setError(null)
    try {
      const result = await loadReleaseLibrary(owner, controller.signal, fetch, { index, tracks })
      if (!controller.signal.aborted) setLibrary(result)
    } catch {
      if (controller.signal.aborted) return
      if (!background) setLibrary(EMPTY_LIBRARY)
      setError("Не удалось загрузить релизы и треки")
    } finally {
      if (current.current === controller) current.current = null
      if (!controller.signal.aborted && !background) setLoading(false)
    }
  }, [owner, ready, index, tracks])

  const reload = useCallback(() => load(false), [load])

  useEffect(() => {
    if (!ready) return
    let active = true
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void load(true)
    }
    document.addEventListener("visibilitychange", onVisibilityChange)
    queueMicrotask(() => {
      if (active) void reload()
    })
    return () => {
      active = false
      document.removeEventListener("visibilitychange", onVisibilityChange)
      current.current?.abort()
      current.current = null
    }
  }, [ready, reload, load])

  return useMemo(() => ({ ...library, owner, loading, error, reload, subscribe, publishSummary }),
    [library, owner, loading, error, reload, subscribe, publishSummary])
}

export function useCabinetTrackOptions() {
  const { tracks, loading } = useCabinetReleases("tracks")
  const options = useMemo(
    () => tracks
      .map((track) => ({ id: track.id, trackName: (track.trackName ?? "").trim() }))
      .filter((track) => track.trackName.length > 0),
    [tracks]
  )
  return { tracks: options, tracksLoading: loading }
}
