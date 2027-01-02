"use client"

import { useCabinetSession } from "@/lib/cabinet/hooks/use-cabinet-session"
import { usePathname, useSearchParams } from "next/navigation"
import { PaymentReturnStatus } from "@/components/payments/payment-return-status"
import { cabinetPaymentContinueHref, readPaymentReturn } from "@/lib/payment-return"
import { CabinetReleasesContext, useCabinetReleaseLibrary } from "@/lib/cabinet/hooks/use-cabinet-releases"
import { Button } from "@/components/ui/button"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { CabinetSidebar } from "./cabinet-sidebar"
import { CabinetTopbar } from "./cabinet-topbar"
import { CabinetSupportChat, openCabinetSupportChat } from "@/components/cabinet/support/cabinet-support-chat"

interface CabinetAppShellProps {
  children: React.ReactNode
}

export function CabinetAppShell({ children }: CabinetAppShellProps) {
  const { user, refresh } = useCabinetSession()
  const library = useCabinetReleaseLibrary(user?.email ?? "")
  const pathname = usePathname()
  const search = useSearchParams()
  // Старый адрес /cabinet сам переводит авторизованного пользователя на страницу подписки.
  const paymentReturn = pathname === "/cabinet" ? null : readPaymentReturn(search)

  return (
    <CabinetReleasesContext.Provider value={library}>
      <SidebarProvider
        className="cabinet-shell h-svh min-h-0 overflow-hidden"
        style={{
          "--sidebar-width": "clamp(228px, 16.42vw, 252px)",
          "--sidebar-width-icon": "4.5rem",
        } as React.CSSProperties}
      >
        <CabinetSidebar />
        <SidebarInset className="cabinet-shell-main max-h-svh min-h-0 overflow-hidden bg-transparent">
          <CabinetTopbar />
          <div className="cabinet-content relative min-h-0 min-w-0 w-full flex-1 overflow-y-auto overflow-x-hidden" data-home={pathname === "/cabinet"}>
            {library.error ? (
              <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                {library.error}
                <Button type="button" size="sm" variant="outline" onClick={() => void library.reload()}>
                  Повторить
                </Button>
              </div>
            ) : null}
            {paymentReturn ? (
              <div className="mx-auto max-w-xl py-6">
                <PaymentReturnStatus
                  cabinet
                  orderId={paymentReturn.orderId}
                  continueHref={cabinetPaymentContinueHref(pathname, search.toString())}
                  continueLabel={pathname === "/cabinet/finance/balance" ? "Перейти к балансу" : "Продолжить"}
                  onSupport={openCabinetSupportChat}
                  onPaid={() => {
                    void refresh({ silent: true })
                    void library.reload()
                  }}
                />
              </div>
            ) : children}
          </div>
        </SidebarInset>
        <CabinetSupportChat />
      </SidebarProvider>
    </CabinetReleasesContext.Provider>
  )
}
