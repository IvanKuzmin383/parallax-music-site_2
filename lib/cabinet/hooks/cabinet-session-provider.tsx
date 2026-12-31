"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { usePathname, useRouter } from "next/navigation"
import type { CabinetUserView } from "../types"

interface CabinetUserResponse {
  user?: {
    email?: string
    displayName?: string
    artistName?: string
    streamingBalance?: number
    walletBalance?: number
    profileCompleteForUpload?: boolean
    canUploadRelease?: boolean
    uploadBlockReason?: string | null
    subscriptionName?: string
    subscriptionExpiresAt?: string
    primaryArtistSlotId?: string
    artistSubscriptions?: CabinetUserView["artistSubscriptions"]
    kycStatus?: CabinetUserView["kycStatus"]
    kycRejectionReason?: string | null
  }
}

interface CabinetSessionContextValue {
  user: CabinetUserView | null
  loading: boolean
  authenticated: boolean
  refresh: (options?: { silent?: boolean }) => Promise<CabinetUserView | null>
  requireAuth: () => void
  logout: () => Promise<void>
}

const CabinetSessionContext = createContext<CabinetSessionContextValue | null>(null)

export function CabinetSessionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [user, setUser] = useState<CabinetUserView | null>(null)
  const pathname = usePathname()
  const [checkedPath, setCheckedPath] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(true)
  const loading = refreshing || checkedPath !== pathname
  const authenticated = user !== null
  const current = useRef<AbortController | null>(null)
  const loggingOut = useRef(false)

  const refresh = useCallback(async (options?: { silent?: boolean }) => {
    if (loggingOut.current) return null
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    if (!options?.silent) setRefreshing(true)
    try {
      const res = await fetch("/api/cabinet/user", {
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
      })
      const data: CabinetUserResponse | null = res.ok ? await res.json() : null
      if (controller.signal.aborted) return null
      const u = data?.user
      if (!u?.email) {
        setUser(null)
        return null
      }
      const view: CabinetUserView = {
        email: u.email,
        displayName: u.displayName || u.artistName,
        streamingBalance: u.streamingBalance ?? 0,
        walletBalance: u.walletBalance ?? 0,
        profileCompleteForUpload: u.profileCompleteForUpload,
        canUploadRelease: u.canUploadRelease,
        uploadBlockReason: u.uploadBlockReason,
        subscriptionName: u.subscriptionName,
        subscriptionExpiresAt: u.subscriptionExpiresAt,
        primaryArtistSlotId: u.primaryArtistSlotId,
        artistSubscriptions: u.artistSubscriptions,
        kycStatus: u.kycStatus ?? "unverified",
        kycRejectionReason: u.kycRejectionReason ?? null,
      }
      setUser(view)
      return view
    } catch {
      if (!controller.signal.aborted) setUser(null)
      return null
    } finally {
      if (!controller.signal.aborted) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (!active) return
      void refresh().finally(() => {
        if (active) setCheckedPath(pathname)
      })
    })
    return () => {
      active = false
      current.current?.abort()
    }
  }, [pathname, refresh])

  const requireAuth = useCallback(() => {
    if (!loading && !authenticated) {
      router.replace("/cabinet")
    }
  }, [loading, authenticated, router])

  const logout = useCallback(async () => {
    loggingOut.current = true
    current.current?.abort()
    setUser(null)
    setRefreshing(true)
    try {
      await fetch("/api/cabinet/auth", { method: "DELETE", credentials: "include" })
    } catch {
      // ignore
    }
    window.location.href = "/cabinet"
  }, [])

  const value = useMemo(
    () => ({ user, loading, authenticated, refresh, requireAuth, logout }),
    [user, loading, authenticated, refresh, requireAuth, logout]
  )

  return <CabinetSessionContext.Provider key={user?.email ?? "guest"} value={value}>{children}</CabinetSessionContext.Provider>
}

export function useCabinetSession(): CabinetSessionContextValue {
  const ctx = useContext(CabinetSessionContext)
  if (!ctx) {
    throw new Error("useCabinetSession must be used within CabinetSessionProvider")
  }
  return ctx
}
