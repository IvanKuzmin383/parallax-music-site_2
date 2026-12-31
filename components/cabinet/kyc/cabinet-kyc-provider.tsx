"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { usePathname, useRouter } from "next/navigation"
import { useCabinetSession } from "@/lib/cabinet/hooks/use-cabinet-session"
import type { CabinetKycStatusView } from "@/lib/cabinet/types"
import { CabinetKycRequiredDialog } from "@/components/cabinet/kyc/cabinet-kyc-required-dialog"
import { CabinetKycFormDialog } from "@/components/cabinet/kyc/cabinet-kyc-form-dialog"

type KycPublicState = {
  kycStatus: CabinetKycStatusView
  kycRejectionReason: string | null
  canSubmit: boolean
  application: {
    id: string
    status: string
    rejectionReason: string | null
    submittedAt: string
  } | null
}

type CabinetKycContextValue = {
  status: CabinetKycStatusView
  rejectionReason: string | null
  loading: boolean
  /** false пока нет статуса из сессии или /api/cabinet/kyc */
  ready: boolean
  refresh: () => Promise<void>
  openRequired: () => void
  openForm: () => void
  isVerified: boolean
}

const CabinetKycContext = createContext<CabinetKycContextValue | null>(null)

function isKycGatedPath(pathname: string | null): boolean {
  if (!pathname) return false
  if (pathname === "/cabinet/upload" || pathname.startsWith("/cabinet/upload/")) return true
  if (
    pathname === "/cabinet/distribution/music-video/upload" ||
    pathname.startsWith("/cabinet/distribution/music-video/upload/")
  ) {
    return true
  }
  return false
}

export function CabinetKycProvider({ children }: { children: ReactNode }) {
  const { user } = useCabinetSession()
  // При смене аккаунта не переносим статус, диалоги и данные формы между пользователями.
  return <SessionKycProvider key={user?.email ?? "guest"}>{children}</SessionKycProvider>
}

function SessionKycProvider({ children }: { children: ReactNode }) {
  const {
    authenticated,
    user,
    loading: sessionLoading,
    refresh: refreshSession,
  } = useCabinetSession()
  const pathname = usePathname()
  const router = useRouter()

  const [state, setState] = useState<KycPublicState | null>(null)
  const [loading, setLoading] = useState(authenticated)
  const [requiredOpen, setRequiredOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const pending = useRef<AbortController | null>(null)

  const loadStatus = useCallback((syncSession: boolean) => {
    pending.current?.abort()
    const request = new AbortController()
    pending.current = request
    return fetch("/api/cabinet/kyc", { credentials: "include", signal: request.signal })
      .then(async (res) => {
        if (!res.ok) return
        const data = (await res.json()) as KycPublicState
        if (request.signal.aborted) return
        setState(data)
        if (data.kycStatus === "verified") {
          setRequiredOpen(false)
          setFormOpen(false)
        }
        if (syncSession) await refreshSession({ silent: true })
      })
      .catch(() => {
        // При отмене или сбое сохраняем последний известный статус.
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false)
      })
  }, [refreshSession])

  useEffect(() => {
    // Сессия уже получена при открытии кабинета. После изменения KYC обновляем её явно.
    if (!authenticated) return
    void loadStatus(false)
    return () => pending.current?.abort()
  }, [authenticated, loadStatus])

  const refresh = useCallback(async () => {
    if (!authenticated) return
    setLoading(true)
    await loadStatus(true)
  }, [authenticated, loadStatus])

  // API - источник истины; до ответа берём kycStatus из сессии, чтобы не мигать "unverified"
  const status: CabinetKycStatusView =
    state?.kycStatus ?? user?.kycStatus ?? "unverified"
  const isVerified = status === "verified"
  const ready =
    !sessionLoading && (!authenticated || state !== null || user !== null)
  const rejectionReason =
    state?.kycRejectionReason ?? user?.kycRejectionReason ?? null

  const gateBlocked = authenticated && ready && !loading && !isVerified && isKycGatedPath(pathname)

  const openRequired = useCallback(() => {
    if (isVerified) return
    setRequiredOpen(true)
  }, [isVerified])

  const openForm = useCallback(() => {
    if (isVerified) {
      setRequiredOpen(false)
      setFormOpen(false)
      return
    }
    setRequiredOpen(false)
    setFormOpen(true)
  }, [isVerified])

  const handleRequiredDismiss = useCallback(() => {
    setRequiredOpen(false)
    if (gateBlocked) {
      router.replace("/cabinet/distribution/music")
    }
  }, [gateBlocked, router])

  const value = useMemo<CabinetKycContextValue>(
    () => ({
      status,
      rejectionReason,
      loading: loading || sessionLoading || !ready,
      ready,
      refresh,
      openRequired,
      openForm,
      isVerified,
    }),
    [
      status,
      rejectionReason,
      loading,
      sessionLoading,
      ready,
      refresh,
      openRequired,
      openForm,
      isVerified,
    ]
  )

  return (
    <CabinetKycContext.Provider value={value}>
      {children}
      <CabinetKycRequiredDialog
        open={(requiredOpen || gateBlocked) && !formOpen && !isVerified}
        status={status}
        onOpenChange={(open) => {
          if (!open) handleRequiredDismiss()
          else if (!isVerified) setRequiredOpen(true)
        }}
        onStartVerification={openForm}
        onDismiss={handleRequiredDismiss}
      />
      {formOpen && !isVerified && (
        <CabinetKycFormDialog
          open
          onOpenChange={setFormOpen}
          status={status}
          rejectionReason={rejectionReason}
          canSubmit={Boolean(state?.canSubmit)}
          onSubmitted={() => {
            void refresh()
            setFormOpen(false)
          }}
        />
      )}
    </CabinetKycContext.Provider>
  )
}

export function useCabinetKyc(): CabinetKycContextValue {
  const ctx = useContext(CabinetKycContext)
  if (!ctx) {
    throw new Error("useCabinetKyc must be used within CabinetKycProvider")
  }
  return ctx
}
