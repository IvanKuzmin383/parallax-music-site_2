"use client"

import { usePathname } from "next/navigation"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { CabinetSidebar } from "./cabinet-sidebar"
import { CabinetTopbar } from "./cabinet-topbar"
import { CabinetAnnouncementsHost } from "@/components/cabinet-announcements-host"
import { CabinetSupportChat } from "@/components/cabinet/support/cabinet-support-chat"
import { cn } from "@/lib/utils"

interface CabinetAppShellProps {
  children: React.ReactNode
}

export function CabinetAppShell({ children }: CabinetAppShellProps) {
  const pathname = usePathname() ?? ""
  /** Дашборд: один холст как у сайдбара, без бликов/зерна. */
  const flatCanvas = pathname === "/cabinet"

  return (
    <SidebarProvider className="h-svh min-h-0 overflow-hidden">
      <CabinetSidebar />
      <SidebarInset
        className={cn(
          "cabinet-shell-main max-h-svh min-h-0 overflow-hidden bg-transparent",
          flatCanvas && "cabinet-shell-main--flat",
        )}
      >
        <CabinetTopbar />
        <main className="relative min-h-0 min-w-0 w-full flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 sm:px-4 md:px-6 md:py-6">
          {children}
        </main>
      </SidebarInset>
      <CabinetAnnouncementsHost />
      <CabinetSupportChat />
    </SidebarProvider>
  )
}
