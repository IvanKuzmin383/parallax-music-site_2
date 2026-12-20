"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

const TABS = [
  { id: "releases", label: "Релизы", href: "/cabinet/distribution/music" },
  { id: "videos", label: "Видеоклипы", href: "/cabinet/distribution/music-video" },
] as const

export type DistributionTabId = (typeof TABS)[number]["id"]

export function resolveDistributionTab(pathname: string): DistributionTabId {
  if (
    pathname === "/cabinet/distribution/music-video" ||
    pathname.startsWith("/cabinet/distribution/music-video/") ||
    pathname.startsWith("/cabinet/music/videos")
  ) {
    return "videos"
  }
  return "releases"
}

export function DistributionSectionTabs({ active }: { active?: DistributionTabId }) {
  const pathname = usePathname() ?? ""
  const current = active ?? resolveDistributionTab(pathname)

  return (
    <nav aria-label="Подразделы дистрибуции" className="cabinet-section-tabs">
      {TABS.map((tab) => {
        const isActive = current === tab.id
        return (
          <Link
            key={tab.id}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            className="cabinet-section-tab"
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
