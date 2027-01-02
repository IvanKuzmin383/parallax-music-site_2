"use client"

import { Suspense, useMemo } from "react"
import { Spinner } from "@/components/ui/spinner"
import { useCabinetSession } from "@/lib/cabinet/hooks/use-cabinet-session"
import { useCabinetReleases } from "@/lib/cabinet/hooks/use-cabinet-releases"
import { pickUpcomingRelease } from "@/lib/cabinet/release-presenters"
import {
  useArtistProjectFilter,
} from "@/lib/cabinet/hooks/use-artist-project-filter"
import { dashboardGlassPanelClass } from "./dashboard-glass"
import {
  DashboardNextRelease,
  DashboardReleaseCalendar,
  DashboardStatsPanel,
  DashboardTasks,
} from "./dashboard-widgets"
import { CabinetSubscriptionExpiredBanner } from "@/components/cabinet/subscription/cabinet-subscription-expired-banner"
import { cn } from "@/lib/utils"
import "./dashboard.css"

function CabinetDashboardPageContent() {
  const { loading: userLoading } = useCabinetSession()
  const { releases, artistCounts, loading: releasesLoading, reload } = useCabinetReleases("index")

  const artistNames = useMemo(() => artistCounts.map((a) => a.name), [artistCounts])
  const { artistFilters, filterRelease, filterByArtistName } = useArtistProjectFilter(artistNames)
  const { tracks } = useCabinetReleases(artistFilters.length ? "tracks" : "projects")
  const scopedTrackIds = useMemo(
    () => artistFilters.length ? filterByArtistName(tracks).map((track) => track.id) : undefined,
    [artistFilters, filterByArtistName, tracks]
  )
  const scopedReleases = useMemo(
    () => filterRelease(releases),
    [filterRelease, releases]
  )

  if (userLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }

  const upcoming = pickUpcomingRelease(scopedReleases)
  const releasesHref =
    artistFilters.length === 0
      ? "/cabinet/distribution/music"
      : `/cabinet/distribution/music?${artistFilters
          .map((a) => `artist=${encodeURIComponent(a)}`)
          .join("&")}`

  return (
    <div className="w-full max-w-none space-y-4 md:space-y-5">
      <CabinetSubscriptionExpiredBanner />

      <div className="cabinet-dashboard">
        <DashboardStatsPanel trackIds={scopedTrackIds} />
        {releasesLoading ? (
          <div
            className={cn(
              dashboardGlassPanelClass,
              "flex min-h-[280px] items-center justify-center"
            )}
          >
            <Spinner className="h-6 w-6" />
          </div>
        ) : (
          <DashboardNextRelease release={upcoming} />
        )}

        {releasesLoading ? (
          <div
            className={cn(
              dashboardGlassPanelClass,
              "flex min-h-[200px] items-center justify-center"
            )}
          >
            <Spinner className="h-6 w-6" />
          </div>
        ) : (
          <DashboardTasks
            releases={scopedReleases}
            onDeleted={() => void reload()}
            allTasksHref={releasesHref}
          />
        )}
        {releasesLoading ? (
          <div
            className={cn(
              dashboardGlassPanelClass,
              "flex min-h-[280px] items-center justify-center"
            )}
          >
            <Spinner className="h-6 w-6" />
          </div>
        ) : (
          <DashboardReleaseCalendar releases={scopedReleases} />
        )}
      </div>
    </div>
  )
}

export function CabinetDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-20">
          <Spinner className="h-8 w-8" />
        </div>
      }
    >
      <CabinetDashboardPageContent />
    </Suspense>
  )
}
