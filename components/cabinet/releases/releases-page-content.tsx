"use client"

import { cabinetPageTitleClass } from "@/components/cabinet/shared/page-header"
import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { LayoutGrid, List, Music, Search, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { EmptyState } from "@/components/cabinet/shared/empty-state"
import {
  ReleaseListCard,
  ReleaseListColumnHeader,
  type ReleaseListLayout,
} from "@/components/cabinet/releases/release-list-card"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useCabinetReleases } from "@/lib/cabinet/hooks/use-cabinet-releases"
import { Spinner } from "@/components/ui/spinner"
import {
  matchesReleaseFilter,
  matchesReleaseSearch,
  RELEASE_FILTERS,
  type ReleaseFilterKey,
} from "@/lib/cabinet/release-status-filter"
import { normalizeArtistForPolicy } from "@/lib/artist-name-normalize"
import type { ReleaseView } from "@/lib/cabinet/types"
import {
  buildArtistCounts,
  useArtistProjectFilter,
} from "@/lib/cabinet/hooks/use-artist-project-filter"
import { cn } from "@/lib/utils"
import { DistributionSectionTabs } from "@/components/cabinet/distribution/distribution-section-tabs"
import { useCabinetKyc } from "@/components/cabinet/kyc/cabinet-kyc-provider"
import { getReleaseUploadStartBlockReason } from "@/lib/cabinet-upload-start-guard"
import { UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED } from "@/lib/cabinet-upload-subscription-client"
import { useCabinetSubscription } from "@/components/cabinet/subscription/cabinet-subscription-provider"

const STAT_LABELS: Record<ReleaseFilterKey, string> = {
  all: "Все релизы",
  draft: "Черновики",
  awaiting_payment: "Ожидают оплаты",
  upload_pending: "Требуется доработка",
  on_moderation: "На модерации",
  on_platforms: "На площадках",
  released: "Выпущены",
  rejected: "Отклонённые",
}

const COUNT_ACTIVE_TONE: Record<ReleaseFilterKey, string> = {
  all: "text-primary",
  draft: "text-foreground",
  awaiting_payment: "text-amber-400",
  upload_pending: "text-amber-400",
  on_moderation: "text-blue-400",
  on_platforms: "text-violet-400",
  released: "text-emerald-400",
  rejected: "text-zinc-300",
}

type SortKey = "newest" | "oldest" | "title"

const RELEASE_LAYOUT_STORAGE_KEY = "cabinet.release-layout"

function ReleaseCards({
  releases,
  layout,
  groupedByArtist = false,
  activeMenuId,
  onMenuOpenChange,
  onDeleted,
}: {
  releases: ReleaseView[]
  layout: ReleaseListLayout
  groupedByArtist?: boolean
  activeMenuId: string | null
  onMenuOpenChange: (releaseId: string, open: boolean) => void
  onDeleted: () => void
}) {
  return (
    <div className={layout === "grid"
      ? "grid grid-cols-2 gap-3 @min-[520px]:grid-cols-3 @min-[720px]:grid-cols-4 @min-[940px]:grid-cols-5 @min-[1160px]:grid-cols-6"
      : "space-y-1.5"}>
      {releases.map((release) => (
        <ReleaseListCard
          key={release.id}
          release={release}
          layout={layout}
          groupedByArtist={groupedByArtist}
          menuOpen={activeMenuId === release.id}
          onMenuOpenChange={(open) => onMenuOpenChange(release.id, open)}
          onDeleted={onDeleted}
        />
      ))}
    </div>
  )
}

function sortReleases(list: ReleaseView[], sort: SortKey): ReleaseView[] {
  const sorted = [...list]
  sorted.sort((a, b) => {
    if (sort === "title") {
      return a.title.localeCompare(b.title, "ru")
    }
    const da = a.releaseDate ?? ""
    const db = b.releaseDate ?? ""
    if (da && db && da !== db) {
      return sort === "newest" ? db.localeCompare(da) : da.localeCompare(db)
    }
    return sort === "newest" ? b.id.localeCompare(a.id) : a.id.localeCompare(b.id)
  })
  return sorted
}

function UploadReleaseButton({
  variant = "default",
  artist,
}: {
  variant?: "default" | "outline"
  artist?: string
}) {
  const router = useRouter()
  const { isVerified, openRequired, loading: kycLoading, ready: kycReady } = useCabinetKyc()
  const { handleUploadBlock } = useCabinetSubscription()
  const [gateReady, setGateReady] = useState(false)
  const [clickBusy, setClickBusy] = useState(false)

  useEffect(() => {
    // Прогрев /api/cabinet/user; готовность кнопки не ждёт полный ответ подписки
    void fetch("/api/cabinet/user", { credentials: "include" }).finally(() => setGateReady(true))
  }, [])

  const busy = !gateReady || kycLoading || !kycReady || clickBusy
  const uploadHref = artist
    ? `/cabinet/upload?artist=${encodeURIComponent(artist)}`
    : "/cabinet/upload"

  const handleClick = async () => {
    if (busy) return
    if (!isVerified) {
      openRequired()
      return
    }
    setClickBusy(true)
    try {
      const block = await getReleaseUploadStartBlockReason()
      if (block) {
        handleUploadBlock(block || UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED)
        return
      }
      router.push(uploadHref)
    } finally {
      setClickBusy(false)
    }
  }

  return (
    <Button type="button" variant={variant} disabled={busy} onClick={() => void handleClick()}>
      <Upload className="h-4 w-4 mr-2" />
      Загрузить релиз
    </Button>
  )
}

export function MusicReleasesPageContent() {
  const { releases, loading, reload } = useCabinetReleases()
  const [filter, setFilter] = useState<ReleaseFilterKey>("all")
  const [query, setQuery] = useState("")
  const [sort, setSort] = useState<SortKey>("newest")
  const [layout, setLayout] = useState<ReleaseListLayout>("list")
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null)

  const changeReleaseMenu = (releaseId: string, open: boolean) => {
    setActiveMenuId((current) => open ? releaseId : current === releaseId ? null : current)
  }

  useEffect(() => {
    try {
      if (localStorage.getItem(RELEASE_LAYOUT_STORAGE_KEY) === "grid") setLayout("grid")
    } catch {
      // The switch remains usable when browser storage is unavailable.
    }
  }, [])

  const changeLayout = (value: string) => {
    if (value !== "list" && value !== "grid") return
    setActiveMenuId(null)
    setLayout(value)
    try {
      localStorage.setItem(RELEASE_LAYOUT_STORAGE_KEY, value)
    } catch {
      // The selected layout is still available until navigation.
    }
  }

  const artistCounts = useMemo(() => buildArtistCounts(releases), [releases])
  const artistNames = useMemo(() => artistCounts.map((a) => a.name), [artistCounts])
  const { artistFilters, setArtists, isAll, filterRelease } =
    useArtistProjectFilter(artistNames)
  const showArtistSwitcher = artistCounts.length > 1

  const artistScoped = useMemo(
    () => filterRelease(releases),
    [filterRelease, releases],
  )

  const counts = useMemo(() => {
    const map = {} as Record<ReleaseFilterKey, number>
    for (const f of RELEASE_FILTERS) {
      map[f.key] =
        f.key === "all"
          ? artistScoped.length
          : artistScoped.filter((r) => matchesReleaseFilter(r, f.key)).length
    }
    return map
  }, [artistScoped])

  const filtered = useMemo(() => {
    const list = artistScoped.filter(
      (r) => matchesReleaseFilter(r, filter) && matchesReleaseSearch(r, query)
    )
    return sortReleases(list, sort)
  }, [artistScoped, filter, query, sort])

  const groupedForAllArtists = useMemo(() => {
    if (!showArtistSwitcher || !isAll) return null
    const groups: { artist: string; items: ReleaseView[] }[] = []
    const indexByNorm = new Map<string, number>()
    for (const release of filtered) {
      const name = release.artist?.trim() || "Без артиста"
      const norm = normalizeArtistForPolicy(name) || "__empty__"
      const existing = indexByNorm.get(norm)
      if (existing === undefined) {
        indexByNorm.set(norm, groups.length)
        groups.push({ artist: name, items: [release] })
      } else {
        groups[existing]!.items.push(release)
      }
    }
    groups.sort((a, b) => a.artist.localeCompare(b.artist, "ru"))
    return groups
  }, [filtered, showArtistSwitcher, isAll])

  const resetFilters = () => {
    setFilter("all")
    setQuery("")
    setArtists([])
  }

  const uploadArtist = artistFilters.length === 1 ? artistFilters[0] : undefined

  return (
    <div className="@container w-full max-w-none space-y-4">
      <div className="flex flex-col gap-3 @min-[850px]:flex-row @min-[850px]:items-center @min-[850px]:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className={cabinetPageTitleClass}>
            Дистрибуция
          </h1>
          <DistributionSectionTabs active="releases" />
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="relative min-w-32 flex-1 @min-[560px]:w-[15rem] @min-[560px]:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по релизам"
              className="h-9 border-0 bg-muted/25 pl-9 shadow-none focus-visible:ring-0"
              aria-label="Поиск релизов"
            />
          </div>
          <ToggleGroup
            type="single"
            value={layout}
            onValueChange={changeLayout}
            aria-label="Вид списка релизов"
            className="h-9 shrink-0 gap-0.5 rounded-lg bg-muted/25 p-0.5"
          >
            <ToggleGroupItem
              value="list"
              aria-label="Список"
              title="Список"
              className="size-8 gap-0 rounded-md p-0 data-[state=on]:bg-primary/15 data-[state=on]:text-primary"
            >
              <List className="size-4" aria-hidden />
            </ToggleGroupItem>
            <ToggleGroupItem
              value="grid"
              aria-label="Плитка"
              title="Плитка"
              className="size-8 gap-0 rounded-md p-0 data-[state=on]:bg-primary/15 data-[state=on]:text-primary"
            >
              <LayoutGrid className="size-4" aria-hidden />
            </ToggleGroupItem>
          </ToggleGroup>
          <UploadReleaseButton artist={uploadArtist} />
        </div>
      </div>

      {!loading && artistScoped.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {RELEASE_FILTERS.map((f) => {
            const active = filter === f.key
            const count = counts[f.key]
            const isZero = count === 0
            return (
              <button
                key={`stat-${f.key}`}
                type="button"
                onClick={() => setFilter(f.key)}
                aria-pressed={active}
                className="cabinet-filter"
              >
                <span
                  className={cn(
                    "text-[13px] font-semibold tabular-nums leading-none",
                    active
                      ? COUNT_ACTIVE_TONE[f.key]
                      : isZero
                        ? "text-muted-foreground"
                        : "text-foreground/90",
                  )}
                >
                  {count}
                </span>
                <span className="leading-none">{STAT_LABELS[f.key]}</span>
              </button>
            )
          })}
          <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
            <SelectTrigger className="ml-auto h-9 w-full border-0 bg-muted/25 shadow-none sm:w-[11rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Сначала новые</SelectItem>
              <SelectItem value="oldest">Сначала старые</SelectItem>
              <SelectItem value="title">По названию</SelectItem>
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : releases.length === 0 ? (
        <EmptyState
          title="Релизов пока нет"
          description="Загрузите первый релиз"
          icon={Music}
          action={<UploadReleaseButton artist={uploadArtist} />}
        />
      ) : artistScoped.length === 0 ? (
        <EmptyState
          title="У выбранных проектов пока нет релизов"
          description={
            artistFilters.length > 0
              ? `Загрузите релиз для "${artistFilters.join(", ")}"`
              : "Загрузите первый релиз"
          }
          icon={Music}
          action={<UploadReleaseButton artist={uploadArtist} />}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Ничего не найдено"
          description="Попробуйте другой статус, проект или поисковый запрос"
          icon={Search}
          action={
            <Button variant="outline" onClick={resetFilters}>
              Сбросить фильтры
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {layout === "list" && groupedForAllArtists ? (
            <div className="space-y-7">
              {groupedForAllArtists.map((group) => (
                <section key={group.artist} className="space-y-2.5">
                  <ReleaseListColumnHeader groupTitle={
                    <h2 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold tracking-tight text-foreground">
                      <span>{group.artist}</span>
                      <span aria-hidden="true" className="text-sm text-muted-foreground">·</span>
                      <span className="text-sm font-normal tabular-nums text-foreground/65">
                        {group.items.length}{" "}
                        {group.items.length === 1
                          ? "релиз"
                          : group.items.length < 5
                            ? "релиза"
                            : "релизов"}
                      </span>
                    </h2>
                  } />
                  <ReleaseCards
                    releases={group.items}
                    layout={layout}
                    groupedByArtist
                    activeMenuId={activeMenuId}
                    onMenuOpenChange={changeReleaseMenu}
                    onDeleted={reload}
                  />
                </section>
              ))}
            </div>
          ) : (
            <>
              {layout === "list" ? <ReleaseListColumnHeader /> : null}
              <ReleaseCards
                releases={filtered}
                layout={layout}
                activeMenuId={activeMenuId}
                onMenuOpenChange={changeReleaseMenu}
                onDeleted={reload}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}

