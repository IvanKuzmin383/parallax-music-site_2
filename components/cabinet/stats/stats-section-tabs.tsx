"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"

const TABS = [
  { id: "streaming", label: "Стриминги", href: "/cabinet/music-stats?tab=streaming" },
  { id: "publicka", label: "Музыка для бизнеса", href: "/cabinet/music-stats?tab=publicka" },
] as const

export type StatsTabId = (typeof TABS)[number]["id"]

export function resolveStatsTab(tabParam: string | null): StatsTabId {
  return tabParam === "publicka" ? "publicka" : "streaming"
}

export function StatsSectionTabs({ active }: { active?: StatsTabId }) {
  const pathname = usePathname() ?? ""
  const searchParams = useSearchParams()
  const current =
    active ??
    (pathname.startsWith("/cabinet/publicka")
      ? "publicka"
      : resolveStatsTab(searchParams.get("tab")))

  return (
    <nav aria-label="Подразделы статистики" className="cabinet-section-tabs">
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
