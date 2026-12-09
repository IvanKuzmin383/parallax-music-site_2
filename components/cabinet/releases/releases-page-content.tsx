"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Music, Search, Upload } from "lucide-react"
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
import { ReleaseListCard } from "@/components/cabinet/releases/release-list-card"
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

const STAT_ACTIVE_ACCENT: Record<ReleaseFilterKey, string> = {
  all: "bg-primary/20 ring-1 ring-primary/35",
  draft: "bg-muted/50 ring-1 ring-border/60",
  awaiting_payment: "bg-amber-500/15 ring-1 ring-amber-500/35",
  upload_pending: "bg-amber-500/15 ring-1 ring-amber-500/35",
  on_moderation: "bg-blue-500/15 ring-1 ring-blue-500/35",
  on_platforms: "bg-violet-500/15 ring-1 ring-violet-500/35",
  released: "bg-emerald-500/15 ring-1 ring-emerald-500/35",
  rejected: "bg-zinc-500/15 ring-1 ring-zinc-500/35",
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
    <div className="w-full max-w-none space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold tracking-tight leading-none md:text-2xl">
            Дистрибуция
          </h1>
          <DistributionSectionTabs active="releases" />
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-[15rem]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по названию или артисту"
              className="h-9 border-0 bg-muted/25 pl-9 shadow-none focus-visible:ring-0"
              aria-label="Поиск релизов"
            />
          </div>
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
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm transition-colors",
                  active
                    ? cn("text-foreground", STAT_ACTIVE_ACCENT[f.key])
                    : isZero
                      ? "text-muted-foreground/45 hover:bg-muted/20 hover:text-muted-foreground/70"
                      : "text-foreground/75 hover:bg-muted/30 hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "text-[13px] font-semibold tabular-nums leading-none",
                    active
                      ? COUNT_ACTIVE_TONE[f.key]
                      : isZero
                        ? "text-muted-foreground/40"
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
      ) : groupedForAllArtists ? (
        <div className="space-y-7">
          {groupedForAllArtists.map((group) => (
            <section key={group.artist} className="space-y-2.5">
              <h2 className="flex items-baseline gap-2 text-base font-semibold tracking-tight text-foreground">
                <span>{group.artist}</span>
                <span className="text-sm font-normal tabular-nums text-foreground/45">
                  {group.items.length}{" "}
                  {group.items.length === 1
                    ? "релиз"
                    : group.items.length < 5
                      ? "релиза"
                      : "релизов"}
                </span>
              </h2>
              <div className="flex flex-col gap-1.5">
                {group.items.map((release) => (
                  <ReleaseListCard
                    key={release.id}
                    release={release}
                    onDeleted={() => void reload()}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {filtered.map((release) => (
            <ReleaseListCard key={release.id} release={release} onDeleted={() => void reload()} />
          ))}
        </div>
      )}
    </div>
  )
}

