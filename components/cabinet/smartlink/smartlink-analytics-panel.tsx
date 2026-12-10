"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts"
import { BarChart3, Download, Loader2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import type { SmartlinkAnalyticsReport } from "@/lib/smartlink-analytics"
import {
  isPlatformLinkKey,
  PLATFORM_ICON_SRC,
  SMARTLINK_PLATFORMS,
} from "@/lib/smartlink-platforms"
import {
  isSmartlinkSocialKey,
  SMARTLINK_SOCIALS,
  SOCIAL_ICON_SRC,
} from "@/lib/smartlink-socials"
import { cn } from "@/lib/utils"

const PIE_COLORS = [
  "hsl(217 91% 60%)",
  "hsl(330 80% 62%)",
  "hsl(152 76% 45%)",
  "hsl(38 92% 55%)",
  "hsl(262 70% 62%)",
  "hsl(189 85% 45%)",
  "hsl(0 72% 58%)",
  "hsl(84 60% 48%)",
]

type PeriodKey = "7" | "30" | "90"

const PERIODS: { key: PeriodKey; label: string; days: number }[] = [
  { key: "7", label: "7 дней", days: 7 },
  { key: "30", label: "30 дней", days: 30 },
  { key: "90", label: "90 дней", days: 90 },
]

const DEVICE_LABEL: Record<string, string> = {
  mobile: "Мобильные",
  tablet: "Планшеты",
  desktop: "Десктоп",
  unknown: "Неизвестно",
}

const OS_LABEL: Record<string, string> = {
  windows: "Windows",
  macos: "macOS",
  ios: "iOS",
  android: "Android",
  linux: "Linux",
  other: "Другое",
  unknown: "Неизвестно",
}

const BROWSER_LABEL: Record<string, string> = {
  chrome: "Chrome",
  safari: "Safari",
  firefox: "Firefox",
  edge: "Edge",
  opera: "Opera",
  other: "Другое",
  unknown: "Неизвестно",
}

const dailyChartConfig = {
  views: { label: "Просмотры", color: "hsl(217 91% 60%)" },
  clicks: { label: "Клики", color: "hsl(330 80% 62%)" },
} satisfies ChartConfig

const hoursChartConfig = {
  views: { label: "Просмотры", color: "hsl(217 91% 60%)" },
  clicks: { label: "Клики", color: "hsl(330 80% 62%)" },
} satisfies ChartConfig

function platformLabel(key: string): string {
  if (key.startsWith("social:")) {
    const net = key.slice("social:".length)
    return SMARTLINK_SOCIALS.find((s) => s.key === net)?.label ?? net
  }
  if (key.startsWith("extra:")) return "Доп. ссылка"
  return SMARTLINK_PLATFORMS.find((p) => p.key === key)?.label ?? key
}

function platformIconSrc(key: string): string | null {
  if (key.startsWith("social:")) {
    const net = key.slice("social:".length)
    return isSmartlinkSocialKey(net) ? SOCIAL_ICON_SRC[net] : null
  }
  if (key.startsWith("extra:")) return PLATFORM_ICON_SRC.other
  if (isPlatformLinkKey(key)) return PLATFORM_ICON_SRC[key]
  return null
}

function rangeFor(days: number): { from: string; to: string } {
  const to = new Date()
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000)
  return { from: from.toISOString(), to: to.toISOString() }
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-")
  if (parts.length !== 3) return isoDate
  return `${parts[2]}.${parts[1]}`
}

function BreakdownPie({
  items,
  empty,
  compact = false,
}: {
  items: { label: string; value: number; iconSrc?: string | null }[]
  empty: string
  compact?: boolean
}) {
  const data = useMemo(
    () =>
      items
        .filter((i) => i.value > 0)
        .map((i, idx) => ({
          name: i.label,
          value: i.value,
          iconSrc: i.iconSrc ?? null,
          fill: PIE_COLORS[idx % PIE_COLORS.length],
        })),
    [items],
  )

  if (data.length === 0) {
    return <p className="text-sm text-muted-foreground">{empty}</p>
  }

  const total = data.reduce((sum, d) => sum + d.value, 0)
  const chartConfig = Object.fromEntries(
    data.map((d) => [d.name, { label: d.name, color: d.fill }]),
  ) satisfies ChartConfig

  return (
    <div className={cn("flex flex-col items-center gap-3", compact && "gap-2")}>
      <ChartContainer
        config={chartConfig}
        className={cn(
          "mx-auto w-full",
          compact ? "h-[140px] max-w-[180px]" : "h-[180px] max-w-[220px]",
        )}
      >
        <PieChart>
          <ChartTooltip
            cursor={false}
            content={
              <ChartTooltipContent
                hideLabel
                formatter={(value, name) => {
                  const count = typeof value === "number" ? value : Number(value)
                  const pct = total > 0 ? (count / total) * 100 : 0
                  return (
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">{name}</span>
                      <span className="font-mono font-medium tabular-nums text-foreground">
                        {count.toLocaleString("ru-RU")}
                      </span>
                      <span className="text-muted-foreground">{pct.toFixed(1)}%</span>
                    </div>
                  )
                }}
              />
            }
          />
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius={compact ? 34 : 46}
            outerRadius={compact ? 58 : 74}
            paddingAngle={data.length > 1 ? 2 : 0}
            stroke="transparent"
          >
            {data.map((d) => (
              <Cell key={d.name} fill={d.fill} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
      <ul className="flex w-full flex-wrap justify-center gap-1.5">
        {data.map((d) => {
          const pct = total > 0 ? (d.value / total) * 100 : 0
          return (
            <li
              key={d.name}
              className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-muted/30 px-2 py-1 text-xs"
            >
              {d.iconSrc ? (
                <img
                  src={d.iconSrc}
                  alt=""
                  className="h-3.5 w-3.5 shrink-0 rounded-[20%] object-contain"
                />
              ) : (
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: d.fill }}
                  aria-hidden
                />
              )}
              <span className="truncate">{d.name}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {d.value} · {pct.toFixed(0)}%
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

type SmartlinkAnalyticsPanelProps = {
  apiPath: string
  exportPath?: string
  className?: string
  /** Заголовок периода в блоке графика */
  periodHint?: boolean
}

export function SmartlinkAnalyticsPanel({
  apiPath,
  exportPath,
  className,
}: SmartlinkAnalyticsPanelProps) {
  const [period, setPeriod] = useState<PeriodKey>("7")
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<SmartlinkAnalyticsReport | null>(null)

  const periodLabel = PERIODS.find((p) => p.key === period)?.label ?? "7 дней"

  const load = useCallback(
    async (days: number, opts?: { soft?: boolean }) => {
      const soft = Boolean(opts?.soft)
      if (soft) setRefreshing(true)
      else setLoading(true)
      setError(null)
      try {
        const { from, to } = rangeFor(days)
        const res = await fetch(
          `${apiPath}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
          { credentials: "include", cache: "no-store" },
        )
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null
          throw new Error(body?.error || "Не удалось загрузить статистику")
        }
        const data = (await res.json()) as SmartlinkAnalyticsReport
        setReport(data)
      } catch (e) {
        if (!soft) setReport(null)
        setError(e instanceof Error ? e.message : "Ошибка загрузки")
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [apiPath],
  )

  useEffect(() => {
    const days = PERIODS.find((p) => p.key === period)?.days ?? 7
    void load(days)
  }, [period, load])

  const onExport = async () => {
    if (!exportPath) return
    setExporting(true)
    try {
      const days = PERIODS.find((p) => p.key === period)?.days ?? 7
      const { from, to } = rangeFor(days)
      const res = await fetch(
        `${exportPath}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { credentials: "include" },
      )
      if (!res.ok) throw new Error("Не удалось скачать CSV")
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `smartlink-events-${period}d.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      setError("Не удалось скачать CSV")
    } finally {
      setExporting(false)
    }
  }

  const dailyChart = useMemo(
    () =>
      (report?.daily ?? []).map((d) => ({
        ...d,
        shortDate: formatShortDate(d.date),
      })),
    [report?.daily],
  )

  const hoursChart = useMemo(
    () =>
      (report?.hours ?? []).map((h) => ({
        ...h,
        label: `${String(h.hour).padStart(2, "0")}`,
      })),
    [report?.hours],
  )

  const totals = report?.totals
  const platforms = report?.platforms ?? []

  return (
    <div className={cn("space-y-6", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          <BarChart3 className="h-4 w-4" />
          Статистика
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {PERIODS.map((p) => (
            <Button
              key={p.key}
              type="button"
              size="sm"
              variant={period === p.key ? "default" : "outline"}
              className="h-8 px-3 text-xs"
              onClick={() => setPeriod(p.key)}
            >
              {p.label}
            </Button>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 px-3 text-xs"
            disabled={loading || refreshing}
            onClick={() => {
              const days = PERIODS.find((p) => p.key === period)?.days ?? 7
              void load(days, { soft: true })
            }}
          >
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", refreshing && "animate-spin")} />
            Обновить
          </Button>
          {exportPath ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 px-3 text-xs"
              disabled={exporting || loading || refreshing}
              onClick={() => void onExport()}
            >
              {exporting ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="mr-1.5 h-3.5 w-3.5" />
              )}
              CSV
            </Button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Загрузка...
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : !totals || (totals.views === 0 && totals.clicks === 0) ? (
        <p className="rounded-xl border border-border/70 bg-card/30 px-4 py-8 text-sm text-muted-foreground">
          Пока нет данных. Откройте публичную ссылку в новой вкладке и кликните по площадкам -
          счётчики обновляются сразу.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                { label: "Просмотры", value: totals.views },
                { label: "Уники", value: totals.uniqueVisitors },
                { label: "Клики", value: totals.clicks },
                { label: "CTR", value: `${totals.ctr}%` },
              ] as const
            ).map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl border border-border/70 bg-card/40 px-4 py-3"
              >
                <p className="text-[11px] text-muted-foreground">{kpi.label}</p>
                <p className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight">
                  {kpi.value}
                </p>
              </div>
            ))}
          </div>

          {totals.audioUnlocks > 0 ? (
            <p className="text-xs text-muted-foreground">
              Разблокировок аудио: {totals.audioUnlocks}
            </p>
          ) : null}

          <div className="grid gap-4 rounded-2xl border border-border/70 bg-card/30 p-4 lg:grid-cols-[minmax(0,1fr)_240px] lg:gap-6 lg:p-5">
            <div className="min-w-0 space-y-3">
              <div>
                <h3 className="text-base font-semibold">Просмотры и клики</h3>
                <p className="text-sm text-muted-foreground">Данные за последние {periodLabel}</p>
              </div>
              <ChartContainer config={dailyChartConfig} className="h-[280px] w-full">
                <AreaChart data={dailyChart} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="slViewsFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-views)" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="var(--color-views)" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="slClicksFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-clicks)" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="var(--color-clicks)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} strokeDasharray="3 6" className="stroke-border/60" />
                  <XAxis
                    dataKey="shortDate"
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                    minTickGap={20}
                  />
                  <YAxis tickLine={false} axisLine={false} width={36} tickMargin={6} />
                  <ChartTooltip
                    cursor={{ stroke: "hsl(var(--muted-foreground))", strokeOpacity: 0.25 }}
                    content={<ChartTooltipContent indicator="line" />}
                  />
                  <Area
                    type="monotone"
                    dataKey="views"
                    stroke="var(--color-views)"
                    fill="url(#slViewsFill)"
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="clicks"
                    stroke="var(--color-clicks)"
                    fill="url(#slClicksFill)"
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </AreaChart>
              </ChartContainer>
            </div>

            <aside className="flex flex-col gap-3 rounded-xl border border-border/60 bg-background/50 p-4">
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[hsl(217_91%_60%)]" />
                    Просмотры
                  </span>
                  <span className="font-semibold tabular-nums">{totals.views}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[hsl(330_80%_62%)]" />
                    Клики
                  </span>
                  <span className="font-semibold tabular-nums">{totals.clicks}</span>
                </div>
              </div>
              {platforms.length > 0 ? (
                <ul className="space-y-1.5 border-t border-border/50 pt-3 text-sm">
                  {platforms.slice(0, 8).map((p) => {
                    const icon = platformIconSrc(p.key)
                    return (
                      <li key={p.key} className="flex items-center justify-between gap-2">
                        <span className="inline-flex min-w-0 items-center gap-2 text-muted-foreground">
                          {icon ? (
                            <img
                              src={icon}
                              alt=""
                              className="h-4 w-4 shrink-0 rounded-[20%] object-contain"
                            />
                          ) : null}
                          <span className="truncate">{platformLabel(p.key)}</span>
                        </span>
                        <span className="tabular-nums">{p.clicks}</span>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="border-t border-border/50 pt-3 text-xs text-muted-foreground">
                  Кликов по площадкам пока нет
                </p>
              )}
            </aside>
          </div>

          <div className="space-y-3 rounded-2xl border border-border/70 bg-card/30 p-4 lg:p-5">
            <div>
              <h3 className="text-base font-semibold">По часам суток</h3>
              <p className="text-sm text-muted-foreground">UTC - когда заходят и кликают</p>
            </div>
            <ChartContainer config={hoursChartConfig} className="h-[220px] w-full">
              <LineChart data={hoursChart} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 6" className="stroke-border/60" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
                <YAxis tickLine={false} axisLine={false} width={36} tickMargin={6} />
                <ChartTooltip
                  cursor={{ stroke: "hsl(var(--muted-foreground))", strokeOpacity: 0.25 }}
                  content={<ChartTooltipContent indicator="line" />}
                />
                <Line
                  type="monotone"
                  dataKey="views"
                  stroke="var(--color-views)"
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
                <Line
                  type="monotone"
                  dataKey="clicks"
                  stroke="var(--color-clicks)"
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
              </LineChart>
            </ChartContainer>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <div className="space-y-3 rounded-2xl border border-border/70 bg-card/30 p-4">
              <div>
                <h3 className="text-sm font-semibold">Площадки</h3>
                <p className="text-xs text-muted-foreground">Клики за {periodLabel}</p>
              </div>
              <BreakdownPie
                items={platforms.map((p) => ({
                  label: platformLabel(p.key),
                  value: p.clicks,
                  iconSrc: platformIconSrc(p.key),
                }))}
                empty="Кликов по площадкам нет"
              />
            </div>
            <div className="space-y-3 rounded-2xl border border-border/70 bg-card/30 p-4">
              <div>
                <h3 className="text-sm font-semibold">Страны</h3>
                <p className="text-xs text-muted-foreground">Данные за последние {periodLabel}</p>
              </div>
              <BreakdownPie
                items={(report?.countries ?? [])
                  .filter((c) => c.country !== "XX" && c.country !== "??")
                  .map((c) => ({ label: c.country, value: c.views }))}
                empty="Пока нет визитов со страной. Откройте публичную ссылку ещё раз - новые просмотры уже пишут GeoIP"
              />
            </div>
            <div className="space-y-3 rounded-2xl border border-border/70 bg-card/30 p-4">
              <div>
                <h3 className="text-sm font-semibold">Города</h3>
                <p className="text-xs text-muted-foreground">Данные за последние {periodLabel}</p>
              </div>
              <BreakdownPie
                items={(report?.cities ?? []).map((c) => ({
                  label: c.country ? `${c.city} (${c.country})` : c.city,
                  value: c.views,
                }))}
                empty="Города пока не пишутся: на nginx только Country DB, для City нужен MaxMind GeoLite2"
              />
            </div>
            <div className="space-y-3 rounded-2xl border border-border/70 bg-card/30 p-4">
              <div>
                <h3 className="text-sm font-semibold">Источники</h3>
                <p className="text-xs text-muted-foreground">Откуда пришли</p>
              </div>
              <BreakdownPie
                items={(report?.sources ?? []).map((s) => ({
                  label: s.source,
                  value: s.views,
                }))}
                empty="Источников пока нет"
              />
            </div>
            <div className="space-y-3 rounded-2xl border border-border/70 bg-card/30 p-4">
              <div>
                <h3 className="text-sm font-semibold">Устройства</h3>
                <p className="text-xs text-muted-foreground">Просмотры</p>
              </div>
              <BreakdownPie
                items={(report?.devices ?? []).map((d) => ({
                  label: DEVICE_LABEL[d.device] ?? d.device,
                  value: d.views,
                }))}
                empty="Нет данных"
              />
            </div>
            <div className="space-y-3 rounded-2xl border border-border/70 bg-card/30 p-4">
              <div>
                <h3 className="text-sm font-semibold">ОС и браузеры</h3>
                <p className="text-xs text-muted-foreground">Топ по просмотрам</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <BreakdownPie
                  compact
                  items={(report?.os ?? []).map((o) => ({
                    label: OS_LABEL[o.os] ?? o.os,
                    value: o.views,
                  }))}
                  empty="Нет данных"
                />
                <BreakdownPie
                  compact
                  items={(report?.browsers ?? []).map((b) => ({
                    label: BROWSER_LABEL[b.browser] ?? b.browser,
                    value: b.views,
                  }))}
                  empty="Нет данных"
                />
              </div>
            </div>
            {(report?.campaigns?.length ?? 0) > 0 ? (
              <div className="space-y-3 rounded-2xl border border-border/70 bg-card/30 p-4 md:col-span-2 xl:col-span-3">
                <div>
                  <h3 className="text-sm font-semibold">UTM-кампании</h3>
                  <p className="text-xs text-muted-foreground">По параметру utm_campaign</p>
                </div>
                <BreakdownPie
                  items={(report?.campaigns ?? []).map((c) => ({
                    label: c.campaign,
                    value: c.views,
                  }))}
                  empty="Добавьте utm_campaign в ссылку на смартлинк"
                />
              </div>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
