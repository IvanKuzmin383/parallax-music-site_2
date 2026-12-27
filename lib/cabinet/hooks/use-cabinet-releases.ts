"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { EMPTY_LIBRARY, loadReleaseLibrary, type ReleaseLibrary } from "../release-library"

type CabinetLibraryState = ReleaseLibrary & {
  loading: boolean
  error: string | null
  reload: () => Promise<void>
}

// На публичных страницах услуг нет сессии кабинета. Там каталог не запрашиваем.
export const CabinetReleasesContext = createContext<CabinetLibraryState>({
  ...EMPTY_LIBRARY,
  loading: false,
  error: null,
  reload: async () => {},
})

export function useCabinetReleases() {
  return useContext(CabinetReleasesContext)
}

/** Вызывается один раз в оболочке авторизованного кабинета. */
export function useCabinetReleaseLibrary(owner: string) {
  const [library, setLibrary] = useState<ReleaseLibrary>(EMPTY_LIBRARY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const current = useRef<AbortController | null>(null)
  const activeOwner = useRef<string | null>(null)

  const load = useCallback(async (background: boolean) => {
    if (!owner || activeOwner.current !== owner) return
    if (background && current.current) return
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    if (!background) setLoading(true)
    setError(null)
    try {
      const result = await loadReleaseLibrary(owner, controller.signal)
      if (!controller.signal.aborted) setLibrary(result)
    } catch {
      if (controller.signal.aborted) return
      if (!background) setLibrary(EMPTY_LIBRARY)
      setError("Не удалось загрузить релизы и треки")
    } finally {
      if (current.current === controller) current.current = null
      if (!controller.signal.aborted && !background) setLoading(false)
    }
  }, [owner])

  const reload = useCallback(() => load(false), [load])

  useEffect(() => {
    activeOwner.current = owner
    let active = true
    // Один обработчик на кабинет. Фоновая загрузка не размонтирует открытые формы.
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void load(true)
    }
    document.addEventListener("visibilitychange", onVisibilityChange)
    // Не отправляем запросы от уже размонтированного дерева, в том числе в Strict Mode.
    queueMicrotask(() => {
      if (active) void reload()
    })
    return () => {
      active = false
      document.removeEventListener("visibilitychange", onVisibilityChange)
      activeOwner.current = null
      current.current?.abort()
      current.current = null
    }
  }, [owner, reload, load])

  return useMemo(() => ({ ...library, loading, error, reload }), [library, loading, error, reload])
}

export function useCabinetTrackOptions() {
  const { tracks, loading } = useCabinetReleases()
  const options = useMemo(
    () => tracks
      .map((track) => ({ id: track.id, trackName: (track.trackName ?? "").trim() }))
      .filter((track) => track.trackName.length > 0),
    [tracks]
  )
  return { tracks: options, tracksLoading: loading }
}
