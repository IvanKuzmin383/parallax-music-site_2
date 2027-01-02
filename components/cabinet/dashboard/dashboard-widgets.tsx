"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
import {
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
} from "date-fns"
import { ru } from "date-fns/locale"
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Music,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
import {
  CABINET_CHART_MARGIN,
  CabinetAreaGradient,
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
import {
  dashboardPeriod,
  loadDashboardSeries,
  type DashboardDay,
  type DashboardPeriod,
} from "@/lib/cabinet/dashboard-series"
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

const chartConfig = {
  plays: { label: "Прослушивания", color: "var(--primary)" },
} satisfies ChartConfig

export function DashboardStatsPanel({ trackIds }: { trackIds?: string[] }) {
  const [period, setPeriod] = useState<DashboardPeriod>(30)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [series, setSeries] = useState<DashboardDay[]>([])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      setLoading(true)
      setFailed(false)
      try {
        const days = await loadDashboardSeries(trackIds, signal)
        if (!signal.aborted) setSeries(days)
      } catch {
        if (!signal.aborted) setFailed(true)
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [trackIds, attempt])

  const { chartData, total, change } = useMemo(() => dashboardPeriod(series, period), [series, period])
  const periods = [7, 30, 90] as const

  return (
    <section className={cn(dashboardGlassPanelClass, "dash-stats")} aria-busy={loading}>
      <div className="dash-head">
        <h2>Статистика</h2>
        <Link href="/cabinet/music-stats">
          Перейти к статистике <ArrowRight />
        </Link>
      </div>
      <div className="dash-metrics">
        <div aria-live="polite">
          <div className="flex items-center gap-3">
            <strong>{loading || failed ? "…" : total.toLocaleString("ru-RU")}</strong>
            {!loading && !failed && change !== null && (
              <span
                className="dash-change"
                data-direction={change > 0 ? "up" : change < 0 ? "down" : "same"}
                title={`По сравнению с предыдущими ${period} днями`}
              >
                {change > 0 ? <ArrowUpRight /> : change < 0 ? <ArrowDownRight /> : null}
                {change.toLocaleString("ru-RU", { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" })}
                <span className="sr-only"> по сравнению с предыдущими {period} днями</span>
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">Прослушивания</p>
        </div>
        <div className="dash-periods" role="group" aria-label="Период статистики">
          {periods.map((key) => (
            <button type="button" key={key} aria-pressed={period === key} onClick={() => setPeriod(key)}>
              {key} дней
            </button>
          ))}
        </div>
      </div>

      <div className="dash-plot">
        {loading ? <Spinner className="size-6" /> : failed ? (
          <div role="alert" className="text-center text-sm text-muted-foreground">
            <p>Не удалось загрузить статистику</p>
            <Button variant="ghost" size="sm" onClick={() => setAttempt((n) => n + 1)}>Повторить</Button>
          </div>
        ) : (
          <ChartContainer config={chartConfig} className="absolute inset-0 h-full w-full aspect-auto" aria-label={`Прослушивания за ${period} дней`}>
            <AreaChart data={chartData} margin={CABINET_CHART_MARGIN}>
              <defs>
                <linearGradient id="dashPlaysLine">
                  <stop offset="0%" stopColor="#d9375f" />
                  <stop offset="60%" stopColor="#ff5165" />
                  <stop offset="100%" stopColor="var(--chart-end)" />
                </linearGradient>
                <CabinetAreaGradient id="dashPlaysFill" color="var(--color-plays)" topOpacity={0.34} bottomOpacity={0.01} />
              </defs>
              <CartesianGrid vertical={false} strokeDasharray="3 5" stroke="var(--border)" />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                interval="preserveStartEnd"
                minTickGap={18}
                tickFormatter={(date) => format(parseISO(date), period === 7 ? "EEEEEE" : "d MMM", { locale: ru })}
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
                content={<ChartTooltipContent indicator="line" labelFormatter={(date) => format(parseISO(date), "d MMMM yyyy", { locale: ru })} />}
              />
              <Area
                dataKey="plays"
                stroke="url(#dashPlaysLine)"
                {...cabinetAreaSeriesProps("dashPlaysFill")}
                isAnimationActive={false}
                dot={({ cx, cy, index }) => index === chartData.length - 1 ? (
                  <g key={index}>
                    <circle cx={cx} cy={cy} r={8} fill="var(--chart-end)" opacity={0.18} />
                    <circle cx={cx} cy={cy} r={4} fill="var(--chart-end)" />
                  </g>
                ) : <g key={index} />}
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
      <section className={cn(dashboardGlassPanelClass, "dash-upcoming flex min-h-[260px] flex-col")}>
        <h2 className="text-lg font-semibold">Ближайший релиз</h2>
        <div className="mt-4 flex flex-1 flex-col items-center justify-center gap-4 rounded-xl p-6 text-center">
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
        "dash-release @container relative flex min-h-[280px] overflow-hidden",
      )}
    >
      <button
        type="button"
        onClick={open}
        aria-label={`Ближайший релиз ${title}. ${actionLabel}`}
        className="group relative flex min-h-[280px] w-full flex-col overflow-hidden text-left text-white"
      >
        <div className="absolute inset-0 bg-muted">
          {release.coverUrl ? (
            <Image
              src={release.coverUrl}
              alt=""
              fill
              loading="eager"
              className="object-cover motion-safe:transition-transform motion-safe:duration-700 motion-safe:group-hover:scale-[1.04]"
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
          className="dash-overlay absolute inset-0"
          aria-hidden
        />

        <div className="dash-release-info relative flex w-full flex-1 flex-col justify-between gap-6">
          <div className="flex items-start justify-between gap-3">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/90">
              <CalendarClock className="size-4" /> Ближайший релиз
            </p>
            {days != null && days > 0 ? (
              <div className="text-right leading-none">
                <p className="dash-countdown tabular-nums">{days}</p>
                <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-white/70">
                  {pluralDays(days)}
                </p>
              </div>
            ) : days === 0 ? (
              <p className="text-sm font-semibold text-white/90">Сегодня</p>
            ) : null}
          </div>

          <div className="dash-release-footer">
            <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
              {showArtist ? (
                <p className="text-sm font-medium text-white/85 line-clamp-1">{artist}</p>
              ) : null}
              <p className="dash-release-title line-clamp-2">{title}</p>
            </div>
            <div className="space-y-2">
              <StatusBadge
                status={release.status}
                kind="generic"
                className="dash-badge border-white/15 bg-black/35 text-white backdrop-blur-sm"
              />
              <p className="text-sm text-white/90">{dateLabel || "Дата выхода не указана"}</p>
            </div>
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
  const taskTitle = release.title || "Без названия"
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

  const metadata = (
    <>
      <span className="dash-art">
        {release.coverUrl ? (
          <Image src={release.coverUrl} alt="" fill className="object-cover" unoptimized sizes="68px" />
        ) : <Music className="size-5 text-muted-foreground" />}
      </span>
      <span className="min-w-0">
        <span className="block truncate font-medium">{taskTitle}</span>
        <span className="dash-task-artist block truncate text-muted-foreground">
          {release.artist && release.artist !== "-" && `${release.artist} · `}{kindShort(release)}
        </span>
      </span>
    </>
  )

  return (
    <li className="dash-task">
      {wizard ? (
        <button type="button" onClick={goTask} className="dash-task-info" aria-label={`${action} «${taskTitle}»`}>
          {metadata}
        </button>
      ) : (
        <Link href={href} className="dash-task-info">
          {metadata}
        </Link>
      )}
      <span className="dash-task-status" title={releaseStatusHint(release)}>
        <StatusBadge status={release.status} kind="generic" className="dash-badge" />
        <span className="sr-only">{releaseStatusHint(release)}</span>
      </span>
      <div className="dash-task-actions">
        {wizard ? (
          <Button type="button" size="sm" variant="ghost" className="dash-action" data-primary={primary} onClick={goTask}>
            {action}
          </Button>
        ) : (
          <Button asChild size="sm" variant="ghost" className="dash-action" data-primary={primary}>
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
                <Ellipsis className="h-4 w-4" />
                <span className="sr-only">Меню релиза «{taskTitle}»</span>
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
                <AlertDialogDescription className="[overflow-wrap:anywhere]">
                  Релиз «{taskTitle}» будет удалён полностью вместе с обложкой и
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
  const tasks = releases.filter(isDashboardTask)

  return (
    <section className={cn(dashboardGlassPanelClass, "dash-tasks")}>
      <div className="dash-head">
        <h2>Задачи <span className="dash-task-count">{tasks.length}</span></h2>
        <Link href={allTasksHref}>
          Все задачи <ArrowRight />
        </Link>
      </div>

      {tasks.length === 0 ? (
        <p className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-sm text-muted-foreground">
          <CheckCircle2 className="size-8" strokeWidth={1.4} />
          Нет задач - всё в порядке
        </p>
      ) : (
        <ul className="dash-task-list">
          {tasks.slice(0, 5).map((release) => (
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
    return eachDayOfInterval({ start, end })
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
    <section className={cn(dashboardGlassPanelClass, "dash-calendar")}>
      <div className="dash-head">
        <h2>Релизный календарь</h2>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            aria-label="Предыдущий месяц"
            onClick={() => setMonth((m) => startOfMonth(addMonths(m, -1)))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <button
            type="button"
            className="min-w-[7.25rem] text-center text-sm font-medium capitalize hover:text-primary"
            title="Вернуться к текущему месяцу"
            onClick={() => setMonth(startOfMonth(new Date()))}
            aria-live="polite"
          >
            {format(month, "LLLL yyyy", { locale: ru })}
          </button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            aria-label="Следующий месяц"
            onClick={() => setMonth((m) => startOfMonth(addMonths(m, 1)))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="dash-weekdays">
        {weekdays.map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>

      <div className="dash-days">
        {days.map((day) => {
          const key = format(day, "yyyy-MM-dd")
          const items = byDate.get(key) ?? []
          const inMonth = isSameMonth(day, month)
          const today = isSameDay(day, new Date())
          const cover = items[0]?.coverUrl
          const label = format(day, "d MMMM yyyy", { locale: ru })
          const cellClass = cn("dash-day", !inMonth && "dash-adjacent", today && "dash-today")
          const date = <time dateTime={key} aria-current={today ? "date" : undefined}>{format(day, "d")}</time>
          if (items.length) {
            const names = items.map((r) => r.title || "Без названия").join(", ")
            return (
              <Link
                key={key}
                href={taskHref(items[0])}
                className={cn(cellClass, "dash-booked")}
                title={names}
                aria-label={`${label}, ${names}`}
              >
                {cover ? (
                  <Image src={cover} alt="" fill className="object-cover" unoptimized sizes="72px" />
                ) : <Music className="size-5 text-white/80" />}
                {date}
                {items.length > 1 && <span>+{items.length - 1}</span>}
              </Link>
            )
          }

          return (
            <button
              key={key}
              type="button"
              className={cellClass}
              onClick={() => setPendingDate(day)}
              aria-label={`Загрузить релиз на ${label}`}
            >
              {date}
            </button>
          )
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
