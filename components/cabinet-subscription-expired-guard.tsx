"use client"

import { useEffect } from "react"
import { useCabinetSession } from "@/lib/cabinet/hooks/use-cabinet-session"
import { usePathname, useRouter } from "next/navigation"
import { Spinner } from "@/components/ui/spinner"
import {
  isCabinetPathAllowedWhenSubscriptionExpired,
  isCabinetSubscriptionExpiredForNavigation,
} from "@/lib/cabinet-subscription-gate"

export function CabinetSubscriptionExpiredGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const { user, loading } = useCabinetSession()
  const restricted = !isCabinetPathAllowedWhenSubscriptionExpired(pathname)
  const redirect = restricted && !loading && isCabinetSubscriptionExpiredForNavigation(user)

  useEffect(() => {
    if (redirect) router.replace("/cabinet")
  }, [redirect, router])

  if (restricted && (loading || redirect)) {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }

  return <>{children}</>
}
