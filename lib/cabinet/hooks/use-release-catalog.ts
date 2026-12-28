"use client"

import { useCallback, useContext, useEffect, useRef, useState } from "react"
import { CabinetReleasesContext } from "./use-cabinet-releases"
import { catalogUrl, EMPTY_PAGE, loadCatalogPage, type CatalogOptions } from "../release-library"

export function useReleaseCatalog({ enabled = true, ...options }: CatalogOptions & { enabled?: boolean }) {
  const { owner, publishSummary } = useContext(CabinetReleasesContext)
  const url = enabled && owner ? catalogUrl(options) : ""
  const scope = owner + "\n" + catalogUrl({ ...options, page: 1 })
  const requested = options.page ?? 1
  const key = scope + "\n" + requested
  const suggestions = Boolean(options.suggestions)
  const [state, setState] = useState({
    key: "", resolved: "", data: EMPTY_PAGE, loading: false, error: null as string | null,
  })
  const pending = useRef<AbortController | null>(null)
  const query = options.query?.trim() ?? ""
  const lastQuery = useRef("")
  const correction = useRef("")

  const load = useCallback(async (background: boolean) => {
    if (!url || (background && pending.current)) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    if (!background) setState(prev => ({ ...prev, loading: true, error: null }))
    try {
      const data = await loadCatalogPage(owner, url, controller.signal)
      if (controller.signal.aborted) return
      const resolved = scope + "\n" + data.page
      correction.current = resolved !== key ? resolved : ""
      setState({ key, resolved, data, loading: false, error: null })
      if (!suggestions) publishSummary(data)
    } catch {
      if (controller.signal.aborted) return
      setState(prev => ({ ...prev, key, resolved: "", loading: false, error: "Не удалось загрузить релизы" }))
    } finally {
      if (pending.current === controller) pending.current = null
    }
  }, [key, scope, owner, url, suggestions, publishSummary])

  useEffect(() => {
    if (!url) {
      lastQuery.current = ""
      setState({ key: "", resolved: "", data: EMPTY_PAGE, loading: false, error: null })
      return
    }
    const delay = query && query !== lastQuery.current ? 250 : 0
    // Удаление могло убрать последнюю страницу. Сервер уже отдал предыдущую.
    const timer = correction.current === key ? undefined : window.setTimeout(() => {
      lastQuery.current = query
      void load(false)
    }, delay)
    correction.current = ""
    const refresh = () => {
      if (document.visibilityState === "visible" && lastQuery.current === query) void load(true)
    }
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", refresh)
      pending.current?.abort()
      pending.current = null
    }
  }, [key, load, url, query])

  const reload = useCallback(() => load(false), [load])
  const loading = Boolean(url) && ((key !== state.key && key !== state.resolved) || state.loading)
  const error = key === state.key ? state.error : null
  const data = state.key.startsWith(owner + "\n") && url ? state.data : EMPTY_PAGE
  return {
    ...data, releases: loading || error ? [] : data.releases,
    loading, error, reload,
  }
}
