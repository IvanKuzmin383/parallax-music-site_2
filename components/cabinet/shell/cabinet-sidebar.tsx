"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { LogOut } from "lucide-react"
import { ParallaxLogo, ParallaxMark } from "@/components/parallax-logo"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import {
  CABINET_SIDEBAR_GROUPS,
  isCabinetDistributionPath,
  isCabinetFinancePath,
  isCabinetPromotionPath,
  isCabinetPublickaPath,
  isCabinetToolsPath,
} from "@/lib/cabinet/navigation"
import { useCabinetSession } from "@/lib/cabinet/hooks/use-cabinet-session"
import { cn } from "@/lib/utils"

function isActive(href: string, pathname: string): boolean {
  if (href === "/cabinet") return pathname === "/cabinet"
  if (href === "/cabinet/finance/balance") return isCabinetFinancePath(pathname)
  if (href === "/cabinet/distribution/music") return isCabinetDistributionPath(pathname)
  if (href === "/cabinet/publicka") return isCabinetPublickaPath(pathname)
  if (href === "/cabinet/promotion") return isCabinetPromotionPath(pathname)
  if (href === "/cabinet/tools") return isCabinetToolsPath(pathname)
  if (href === "/cabinet/music-stats") {
    return pathname === "/cabinet/music-stats" || pathname.startsWith("/cabinet/music-stats/")
  }
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function CabinetSidebar() {
  const pathname = usePathname() ?? ""
  const { logout } = useCabinetSession()

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="px-3 py-3">
        <div className="flex items-center gap-0.5 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-1">
          <Link
            href="/"
            aria-label="Parallax Music"
            className="flex h-11 min-w-0 flex-1 items-center px-1 focus-visible:outline-2 focus-visible:outline-ring group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
          >
            <ParallaxLogo alt="" className="h-auto w-[clamp(149px,11.3vw,182px)] max-w-full group-data-[collapsible=icon]:hidden" />
            <ParallaxMark className="hidden size-7 group-data-[collapsible=icon]:block" />
          </Link>
          <SidebarTrigger className="shrink-0" />
        </div>
      </SidebarHeader>

      <SidebarContent className="cabinet-sidebar-scroll gap-0 overflow-x-hidden">
        {CABINET_SIDEBAR_GROUPS.map((group, groupIndex) => (
          <SidebarGroup
            key={group.id}
            className={cn(groupIndex > 0 && "mt-1.5 pt-1.5", group.label && "pt-1")}
          >
            {group.label ? (
              <SidebarGroupLabel className="h-auto px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
                {group.label}
              </SidebarGroupLabel>
            ) : null}
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive(item.href, pathname)}
                      tooltip={item.label}
                      className="h-9 gap-3 rounded-lg px-3 text-[14px] transition-colors duration-200"
                    >
                      <Link href={item.href}>
                        <item.icon />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border/80">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Выйти"
              className="h-9 gap-3 rounded-lg px-3 text-[14px] text-muted-foreground hover:text-rose-300"
              onClick={() => void logout()}
            >
              <LogOut />
              <span>Выйти</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  )
}
