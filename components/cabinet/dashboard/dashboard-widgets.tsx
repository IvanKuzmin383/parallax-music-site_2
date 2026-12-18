"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
} from "date-fns"
import { ru } from "date-fns/locale"
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Disc3,
  MoreVertical,
  Music,
  Banknote,
  Trash2,
  Wallet,
} from "lucide-react"
import { toast } from "sonner"
import { Area, AreaChart, XAxis, YAxis } from "recharts"
import {
  CABINET_CHART_MARGIN,
  CabinetAreaGradient,
  CabinetChartGrid,
  cabinetAreaSeriesProps,
  cabinetChartTooltipCursor,
} from "@/components/cabinet/shared/cabinet-chart"
import { Button } from "@/components/ui/button"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Spinner } from "@/components/ui/spinner"
import { StatusBadge } from "@/components/cabinet/shared/status-badge"
import type { ReleaseView } from "@/lib/cabinet/types"
import {
  releaseContinueHref,
  releaseContinueLabel,
  releaseStatusHint,
} from "@/lib/cabinet/adapters/map-track-to-release"
import {
  daysUntilRelease,
  releaseDetailHref,
} from "@/lib/cabinet/release-presenters"
import type { MusicStatsResponse } from "@/lib/music-stats-shared"
import { isReleaseDateWeekend } from "@/lib/release-date-validation"
import { isReleaseDateSelectable } from "@/lib/release-date-tiers"
import { cn } from "@/lib/utils"
import { getReleaseUploadStartBlockReason } from "@/lib/cabinet-upload-start-guard"
import { UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED } from "@/lib/cabinet-upload-subscription-client"
import { useCabinetSubscription } from "@/components/cabinet/subscription/cabinet-subscription-provider"
import { dashboardGlassPanelClass } from "./dashboard-glass"

async function goUploadOrToast(
  router: ReturnType<typeof useRouter>,
  href: string,
  onBlock: (reason: string) => void
) {
  const block = await getReleaseUploadStartBlockReason()
  if (block) {
    onBlock(block || UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED)
    return
  }
  router.push(href)
}

function formatRub(amount: number): string {
  const n = Math.abs(amount) % 100
  const last = n % 10
  let word = "рублей"
  if (n < 10 || n > 20) {
    if (last === 1) word = "рубль"
    else if (last >= 2 && last <= 4) word = "рубля"
  }
  return `${amount.toLocaleString("ru-RU")} ${word}`
}

function pluralDays(n: number): string {
  const abs = Math.abs(n) % 100
  const last = abs % 10
  if (abs > 10 && abs < 20) return "дней"
  if (last === 1) return "день"
  if (last >= 2 && last <= 4) return "дня"
  return "дней"
}

function kindShort(release: ReleaseView): string {
  return release.format === "album" ? "Альбом" : "Сингл"
}

function usesWizardAction(release: ReleaseView): boolean {
  return (
    release.kind === "draft" ||
    release.releaseStatus === "upload_pending" ||
    release.releaseStatus === "rejected" ||
    release.releaseStatus === "awaiting_payment" ||
    release.status.includes("доработ") ||
    release.status.includes("оплат") ||
    release.status === "Черновик"
  )
}

function taskHref(release: ReleaseView): string {
  return usesWizardAction(release) ? releaseContinueHref(release) : releaseDetailHref(release)
}

function taskActionLabel(release: ReleaseView): string {
  const label = releaseContinueLabel(release)
  if (label === "Исправить") return "Доработать"
  return label
}

function nextReleaseActionLabel(release: ReleaseView): string {
  if (usesWizardAction(release)) return taskActionLabel(release)
  return "Смотреть релиз"
}

function formatReleaseDateLabel(releaseDate?: string): string | null {
  if (!releaseDate?.trim()) return null
  try {
    const d = parseISO(releaseDate)
    if (Number.isNaN(d.getTime())) return null
    return format(d, "d MMMM yyyy", { locale: ru })
  } catch {
    return null
  }
}

function isDashboardTask(release: ReleaseView): boolean {
  return (
    release.kind === "draft" ||
    release.releaseStatus === "upload_pending" ||
    release.releaseStatus === "awaiting_payment" ||
    release.releaseStatus === "rejected" ||
    release.status.includes("доработ") ||
    release.status.includes("Ожидает оплаты") ||
    release.status === "Черновик"
  )
}

export function DashboardMetricCards({
  releasesCount,
  balance,
  royalty,
}: {
  releasesCount: number
  balance: number
  royalty: number
}) {
  const metricCardClass = cn(
    dashboardGlassPanelClass,
    "group relative flex items-center justify-between gap-4 overflow-hidden px-4 py-3.5 transition-colors duration-200 hover:bg-white/[0.04]",
  )

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Link href="/cabinet/distribution/music" className={metricCardClass}>
        <div className="flex min-w-0 items-center gap-3">
          <Disc3 className="h-5 w-5 shrink-0 text-primary" />
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
              Релизы
            </p>
            <p className="text-2xl font-semibold tabular-nums leading-tight">{releasesCount}</p>
          </div>
        </div>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted/30 text-muted-foreground transition-colors group-hover:bg-muted/45 group-hover:text-primary">
          <ArrowUpRight className="h-4 w-4" />
        </span>
      </Link>

      <Link href="/cabinet/finance/balance" className={metricCardClass}>
        <div className="flex min-w-0 items-center gap-3">
          <Wallet className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
              Баланс
            </p>
            <p className="text-2xl font-semibold tabular-nums leading-tight text-emerald-700 dark:text-emerald-400">
              {formatRub(balance)}
            </p>
          </div>
        </div>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted/30 text-muted-foreground transition-colors group-hover:bg-muted/45 group-hover:text-primary">
          <ArrowUpRight className="h-4 w-4" />
        </span>
      </Link>

      <Link
        href="/cabinet/finance/balance?withdraw=1"
        className={cn(metricCardClass, "sm:col-span-2 lg:col-span-1")}
      >
        <div className="flex min-w-0 items-center gap-3">
          <Banknote className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
              Роялти
            </p>
            <p className="text-2xl font-semibold tabular-nums leading-tight text-amber-700 dark:text-amber-400">
              {formatRub(royalty)}
            </p>
          </div>
        </div>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted/30 text-muted-foreground transition-colors group-hover:bg-muted/45 group-hover:text-primary">
          <ArrowUpRight className="h-4 w-4" />
        </span>
      </Link>
    </div>
  )
}

type PeriodKey = 7 | 30 | 90

const chartConfig = {
  plays: { label: "Прослушивания", color: "var(--primary)" },
} satisfies ChartConfig

export function DashboardStatsPanel() {
  const [period, setPeriod] = useState<PeriodKey>(7)
  const [loading, setLoading] = useState(true)
  const [series, setSeries] = useState<Array<{ date: string; label: string; plays: number }>>([])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const res = await fetch("/api/cabinet/music-stats/batch?platforms=", {
          credentials: "include",
        })
        if (!res.ok) {
          if (!cancelled) setSeries([])
          return
        }
        const data = (await res.json()) as { chart?: MusicStatsResponse[] }
        const byDate = new Map<string, number>()
        for (const platform of data.chart ?? []) {
          for (const day of platform.dailyStats ?? []) {
            byDate.set(day.date, (byDate.get(day.date) ?? 0) + (day.totalPlays || 0))
          }
        }
        if (!cancelled) {
          const end = subDays(new Date(), 1)
          const start = subDays(end, 89)
          const all: Array<{ date: string; label: string; plays: number }> = []
          for (let d = start; d <= end; d = addDays(d, 1)) {
            const iso = format(d, "yyyy-MM-dd")
            all.push({
              date: iso,
              label: format(d, "EEE", { locale: ru }),
              plays: byDate.get(iso) ?? 0,
            })
          }
          setSeries(all)
        }
      } catch {
        if (!cancelled) setSeries([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const chartData = useMemo(() => {
    const slice = series.slice(-period)
    if (period === 7) {
      return slice.map((p) => ({
        ...p,
        label: format(parseISO(p.date), "EEEEEE", { locale: ru }),
      }))
    }
    return slice.map((p, i) => ({
      ...p,
      label:
        period === 30
          ? i % 5 === 0
            ? format(parseISO(p.date), "d MMM", { locale: ru })
            : ""
          : i % 14 === 0
            ? format(parseISO(p.date), "d MMM", { locale: ru })
            : "",
    }))
  }, [series, period])

  const periodTotal = useMemo(
    () => chartData.reduce((sum, point) => sum + point.plays, 0),
    [chartData]
  )

  const periods: Array<{ key: PeriodKey; label: string }> = [
    { key: 7, label: "7 дней" },
    { key: 30, label: "30 дней" },
    { key: 90, label: "90 дней" },
  ]

  return (
    <section className={cn(dashboardGlassPanelClass, "flex h-full flex-col p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-lg font-semibold">Статистика</h2>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="h-2 w-2 shrink-0 rounded-full bg-primary animate-cabinet-dot-pulse" />
            Прослушивания
          </span>
        </div>
        <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
          <Link href="/cabinet/music-stats">
            Перейти к статистике
            <ArrowRight className="ml-1 h-4 w-4" />
          </Link>
        </Button>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3 border-b border-border/60">
        <div className="flex min-w-0 gap-1">
          {periods.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key)}
              className={cn(
                "px-3 py-2 text-sm transition-colors",
                period === p.key
                  ? "border-b-2 border-primary text-foreground font-medium -mb-px"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        {!loading ? (
          <p className="shrink-0 pb-2 text-sm tabular-nums">
            <span className="text-muted-foreground">Всего </span>
            <span className="font-semibold text-foreground">
              {periodTotal.toLocaleString("ru-RU")}
            </span>
          </p>
        ) : null}
      </div>

      <div className="mt-4 flex-1 min-h-[220px]">
        {loading ? (
          <div className="flex h-[220px] items-center justify-center">
            <Spinner className="h-6 w-6" />
          </div>
        ) : (
          <ChartContainer
            config={chartConfig}
            className="h-[220px] w-full aspect-auto [&_.recharts-cartesian-axis-tick_text]:fill-foreground/75!"
          >
            <AreaChart data={chartData} margin={CABINET_CHART_MARGIN}>
              <defs>
                <CabinetAreaGradient id="dashPlaysFill" color="var(--color-plays)" />
              </defs>
              <CabinetChartGrid />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                interval={0}
              />
              <YAxis
                domain={[0, "auto"]}
                width={40}
                tickLine={false}
                axisLine={false}
                tickMargin={6}
                allowDecimals={false}
                tickFormatter={(v: number) => {
                  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v % 1_000_000 === 0 ? 0 : 1)}M`
                  if (v >= 1000) return `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k`
                  return String(v)
                }}
              />
              <ChartTooltip
                cursor={cabinetChartTooltipCursor}
                content={<ChartTooltipContent indicator="line" />}
              />
              <Area
                dataKey="plays"
                stroke="var(--color-plays)"
                {...cabinetAreaSeriesProps("dashPlaysFill")}
              />
            </AreaChart>
          </ChartContainer>
        )}
      </div>
    </section>
  )
}

export function DashboardNextRelease({ release }: { release: ReleaseView | null }) {
  const router = useRouter()
  const { handleUploadBlock } = useCabinetSubscription()

  if (!release) {
    return (
      <section className={cn(dashboardGlassPanelClass, "flex h-full min-h-[280px] flex-col p-5")}>
        <h2 className="text-lg font-semibold">Ближайший релиз</h2>
        <div className="mt-4 flex flex-1 flex-col items-center justify-center gap-4 rounded-xl bg-muted/20 p-6 text-center">
          <Music className="h-10 w-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Нет запланированных релизов</p>
          <Button
            type="button"
            onClick={() => void goUploadOrToast(router, "/cabinet/upload", handleUploadBlock)}
          >
            Загрузить релиз
          </Button>
        </div>
      </section>
    )
  }

  const days = daysUntilRelease(release.releaseDate)
  const dateLabel = formatReleaseDateLabel(release.releaseDate)
  const href = usesWizardAction(release)
    ? releaseContinueHref(release)
    : releaseDetailHref(release)
  const actionLabel = nextReleaseActionLabel(release)
  const title = release.title || "Без названия"
  const artist = release.artist.trim()
  const showArtist = artist.length > 0 && artist !== "-"

  const open = () => {
    if (usesWizardAction(release)) {
      void goUploadOrToast(router, href, handleUploadBlock)
      return
    }
    router.push(href)
  }

  return (
    <section
      className={cn(
        dashboardGlassPanelClass,
        "@container relative h-full min-h-[280px] overflow-hidden rounded-2xl p-0",
      )}
    >
      <button
        type="button"
        onClick={open}
        aria-label={`Ближайший релиз ${title}. ${actionLabel}`}
        className="group relative flex h-full min-h-[280px] w-full flex-col overflow-hidden text-left text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <div className="absolute inset-0 bg-muted">
          {release.coverUrl ? (
            <Image
              src={release.coverUrl}
              alt=""
              fill
              className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              unoptimized
              sizes="(min-width: 1024px) 360px, 100vw"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <Music className="h-12 w-12 text-muted-foreground" />
            </div>
          )}
        </div>
        <div
          className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/20"
          aria-hidden
        />

        <div className="relative z-10 flex h-full flex-col justify-between gap-6 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/80">
              Ближайший релиз
            </p>
            {days != null && days > 0 ? (
              <div className="text-right leading-none">
                <p className="text-3xl font-bold tabular-nums">{days}</p>
                <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-white/70">
                  {pluralDays(days)}
                </p>
              </div>
            ) : days === 0 ? (
              <p className="text-sm font-semibold text-white/90">Сегодня</p>
            ) : null}
          </div>

          <div className="grid gap-y-2 @min-[440px]:grid-cols-[minmax(0,1fr)_auto] @min-[440px]:items-end @min-[440px]:gap-x-5">
            <div className="min-w-0 space-y-2 [overflow-wrap:anywhere] @min-[440px]:col-start-1 @min-[440px]:row-start-1">
              {showArtist ? (
                <p className="text-xs font-medium text-white/75 line-clamp-1">{artist}</p>
              ) : null}
              <p className="text-xl font-semibold leading-snug line-clamp-2 drop-shadow-sm">{title}</p>
            </div>
            <div className="space-y-2 @min-[440px]:col-start-2 @min-[440px]:row-span-2 @min-[440px]:row-start-1 @min-[440px]:text-right">
              <StatusBadge
                status={release.status}
                kind="generic"
                withIcon
                className="border-white/15 text-[10px] backdrop-blur-sm"
              />
              <p className="text-sm text-white/80">{dateLabel || "Дата выхода не указана"}</p>
            </div>
            <span className="inline-flex items-center gap-1 text-sm font-semibold @min-[440px]:col-start-1 @min-[440px]:row-start-2">
              {actionLabel}
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
        </div>
      </button>
    </section>
  )
}

function isDraftRelease(release: ReleaseView): boolean {
  // Только реальный статус draft - не kind "draft" (туда попадают awaiting_payment и др.).
  return (
    release.releaseStatus === "draft" ||
    (!release.releaseStatus && release.status === "Черновик")
  )
}

function DashboardTaskRow({
  release,
  onDeleted,
}: {
  release: ReleaseView
  onDeleted?: () => void
}) {
  const router = useRouter()
  const { handleUploadBlock } = useCabinetSubscription()
  const href = taskHref(release)
  const action = taskActionLabel(release)
  const primary = action === "Оплатить" || action === "Доработать" || action === "Продолжить"
  const wizard = usesWizardAction(release)
  const detailHref = releaseDetailHref(release)
  const showOpenDetail = detailHref !== href
  const canDelete = isDraftRelease(release)
  const showMenu = showOpenDetail || canDelete
  const [deleting, setDeleting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const goTask = () => void goUploadOrToast(router, href, handleUploadBlock)

  const handleDelete = async () => {
    if (deleting) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/cabinet/releases/${release.id}`, {
        method: "DELETE",
        credentials: "include",
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast.error(data.error ?? "Не удалось удалить черновик")
        return
      }
      toast.success("Черновик удалён")
      setConfirmOpen(false)
      onDeleted?.()
    } catch {
      toast.error("Не удалось удалить черновик")
    } finally {
      setDeleting(false)
    }
  }

  return (
    <li className="flex flex-col gap-3 rounded-xl bg-muted/20 p-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {wizard ? (
          <button
            type="button"
            onClick={goTask}
            className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-muted text-left"
          >
            {release.coverUrl ? (
              <Image
                src={release.coverUrl}
                alt=""
                fill
                className="object-cover"
                unoptimized
                sizes="48px"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Music className="h-5 w-5 text-muted-foreground" />
              </div>
            )}
          </button>
        ) : (
          <Link href={href} className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
            {release.coverUrl ? (
              <Image
                src={release.coverUrl}
                alt=""
                fill
                className="object-cover"
                unoptimized
                sizes="48px"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Music className="h-5 w-5 text-muted-foreground" />
              </div>
            )}
          </Link>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {wizard ? (
              <button
                type="button"
                onClick={goTask}
                className="font-medium truncate hover:underline text-left"
              >
                {release.title || "Без названия"}
              </button>
            ) : (
              <Link href={href} className="font-medium truncate hover:underline">
                {release.title || "Без названия"}
              </Link>
            )}
            <span className="text-xs text-foreground/75">{kindShort(release)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={release.status} kind="generic" withIcon className="text-[10px]" />
          </div>
          <p className="text-xs text-foreground/75 line-clamp-1">{releaseStatusHint(release)}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 self-end sm:self-center">
        {wizard ? (
          <Button type="button" size="sm" variant={primary ? "default" : "secondary"} onClick={goTask}>
            {action}
          </Button>
        ) : (
          <Button asChild size="sm" variant={primary ? "default" : "secondary"}>
            <Link href={href}>{action}</Link>
          </Button>
        )}
        {showMenu ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8 text-muted-foreground"
                disabled={deleting}
              >
                <MoreVertical className="h-4 w-4" />
                <span className="sr-only">Меню</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {showOpenDetail ? (
                <DropdownMenuItem asChild>
                  <Link href={detailHref}>Открыть релиз</Link>
                </DropdownMenuItem>
              ) : null}
              {canDelete ? (
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onSelect={(e) => {
                    e.preventDefault()
                    setConfirmOpen(true)
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                  Удалить черновик
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {canDelete ? (
          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Удалить черновик?</AlertDialogTitle>
                <AlertDialogDescription>
                  Релиз "{release.title || "Без названия"}" будет удалён полностью вместе с обложкой и
                  аудиофайлами. Это действие нельзя отменить.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={deleting}>Отмена</AlertDialogCancel>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                >
                  {deleting ? <Spinner className="h-4 w-4 mr-1" /> : null}
                  Удалить
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null}
      </div>
    </li>
  )
}

export function DashboardTasks({
  releases,
  onDeleted,
  allTasksHref = "/cabinet/distribution/music",
}: {
  releases: ReleaseView[]
  onDeleted?: () => void
  allTasksHref?: string
}) {
  const tasks = releases.filter(isDashboardTask).slice(0, 5)

  return (
    <section className={cn(dashboardGlassPanelClass, "flex h-full flex-col p-5")}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Задачи</h2>
        <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
          <Link href={allTasksHref}>
            Все задачи
            <ArrowRight className="ml-1 h-4 w-4" />
          </Link>
        </Button>
      </div>

      {tasks.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">Нет задач - всё в порядке</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {tasks.map((release) => (
            <DashboardTaskRow key={release.id} release={release} onDeleted={onDeleted} />
          ))}
        </ul>
      )}
    </section>
  )
}

export function DashboardReleaseCalendar({ releases }: { releases: ReleaseView[] }) {
  const router = useRouter()
  const { handleUploadBlock } = useCabinetSubscription()
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [pendingDate, setPendingDate] = useState<Date | null>(null)

  const byDate = useMemo(() => {
    const map = new Map<string, ReleaseView[]>()
    for (const r of releases) {
      if (!r.releaseDate?.trim()) continue
      try {
        const key = format(parseISO(r.releaseDate), "yyyy-MM-dd")
        const list = map.get(key) ?? []
        list.push(r)
        map.set(key, list)
      } catch {
        /* skip */
      }
    }
    return map
  }, [releases])

  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(month), { weekStartsOn: 1 })
    const end = endOfWeek(endOfMonth(month), { weekStartsOn: 1 })
    const all = eachDayOfInterval({ start, end })
    // Ровно 4 недели: если месяц даёт 5–6 строк, берём окно по центру сетки
    if (all.length <= 28) return all
    const offset = Math.floor((all.length - 28) / 2)
    const aligned = offset - (offset % 7)
    return all.slice(aligned, aligned + 28)
  }, [month])

  const weekdays = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"]

  const openUploadForDate = () => {
    if (!pendingDate) return
    const day = pendingDate
    setPendingDate(null)
    if (isReleaseDateWeekend(day)) {
      toast.error("Дата публикации не может приходиться на выходной")
      return
    }
    if (!isReleaseDateSelectable(day)) {
      toast.error("Эта дата недоступна для релиза - выберите более поздний будний день")
      return
    }
    const key = format(day, "yyyy-MM-dd")
    void goUploadOrToast(
      router,
      `/cabinet/upload?date=${encodeURIComponent(key)}`,
      handleUploadBlock
    )
  }

  return (
    <section className={cn(dashboardGlassPanelClass, "flex h-full flex-col p-5")}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Релизный календарь</h2>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={() => setMonth((m) => startOfMonth(addMonths(m, -1)))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <p className="min-w-[7.5rem] text-center text-sm font-medium capitalize">
            {format(month, "LLLL yyyy", { locale: ru })}
          </p>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={() => setMonth((m) => startOfMonth(addMonths(m, 1)))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

        <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[11px] uppercase tracking-wide text-foreground/75">
        {weekdays.map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1">
        {days.map((day) => {
          const key = format(day, "yyyy-MM-dd")
          const items = byDate.get(key) ?? []
          const inMonth = isSameMonth(day, month)
          const today = isSameDay(day, new Date())
          const cover = items[0]?.coverUrl
          const href = items[0]
            ? usesWizardAction(items[0])
              ? releaseContinueHref(items[0])
              : releaseDetailHref(items[0])
            : null
          const isFree = items.length === 0

          const cell = (
            <div
              className={cn(
                "relative flex aspect-square flex-col items-center justify-center overflow-hidden rounded-lg p-1 text-xs xl:aspect-auto xl:h-16",
                inMonth ? "bg-muted/15" : "opacity-35",
                today && "ring-1 ring-primary/50",
                items.length > 0 && "bg-muted/30",
                isFree && "cursor-pointer transition-colors hover:bg-muted/40 hover:ring-1 hover:ring-primary/40"
              )}
            >
              <span
                className={cn(
                  "absolute right-1 top-0.5 z-[1] tabular-nums drop-shadow-sm",
                  today ? "font-semibold text-primary" : "text-foreground/75"
                )}
              >
                {format(day, "d")}
              </span>
              {cover ? (
                <span className="relative h-[78%] w-[78%] overflow-hidden rounded-md xl:aspect-square xl:w-auto">
                  <Image src={cover} alt="" fill className="object-cover" unoptimized sizes="72px" />
                </span>
              ) : items.length > 0 ? (
                <span className="flex h-[78%] w-[78%] items-center justify-center rounded-md bg-primary/20 xl:aspect-square xl:w-auto">
                  <Music className="h-5 w-5 text-primary" />
                </span>
              ) : null}
              {items.length > 1 ? (
                <span className="absolute bottom-0.5 right-0.5 z-[1] rounded bg-background/80 px-0.5 text-[9px] text-muted-foreground">
                  +{items.length - 1}
                </span>
              ) : null}
            </div>
          )

          if (href) {
            return (
              <Link key={key} href={href} className="block hover:opacity-90">
                {cell}
              </Link>
            )
          }

          if (isFree) {
            return (
              <button
                key={key}
                type="button"
                className="block w-full text-left"
                onClick={() => setPendingDate(day)}
                aria-label={`Загрузить релиз на ${format(day, "d MMMM yyyy", { locale: ru })}`}
              >
                {cell}
              </button>
            )
          }

          return <div key={key}>{cell}</div>
        })}
      </div>

      <AlertDialog
        open={pendingDate !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDate(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Загрузить релиз?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDate
                ? `Откроется форма создания релиза с датой ${format(pendingDate, "d MMMM yyyy", { locale: ru })}.`
                : "Откроется форма создания релиза."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <Button type="button" onClick={openUploadForDate}>
              Да
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
