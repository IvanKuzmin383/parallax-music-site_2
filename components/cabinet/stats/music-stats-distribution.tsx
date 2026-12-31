"use client"

import { useEffect, useId, useMemo, useRef, useState } from "react"
import { Sector } from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"

export type MusicStatsDistributionItem = {
  key: string
  name: string
  value: number
  percent: number
  color: string
}

const percentFormatter = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 })
export function formatMusicStatsShare(percent: number) {
  return percent > 0 && percent < 0.1 ? "<0,1%" : `${percentFormatter.format(percent)}%`
}

const CENTER = 120
const OUTER = 102
const INNER = 71

function AnimatedShare({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const current = useRef(value)

  useEffect(() => {
    const from = current.current
    if (from === value) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = value
      setShown(value)
      return
    }

    const start = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const progress = Math.min((now - start) / 250, 1)
      current.current = from + (value - from) * (1 - (1 - progress) ** 3)
      setShown(current.current)
      if (progress < 1) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [value])

  return <span aria-hidden>{formatMusicStatsShare(shown)}</span>
}

export function MusicStatsDistribution({
  title,
  items,
  emptyLabel,
}: {
  title: string
  items: MusicStatsDistributionItem[]
  emptyLabel: string
}) {
  const gradientId = useId()
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)
  const [focusedKey, setFocusedKey] = useState<string | null>(null)
  const segments = useMemo(() => {
    const sorted = items.filter((item) => item.value > 0).sort((a, b) => b.value - a.value)
    const total = sorted.reduce((sum, item) => sum + item.value, 0)
    const sweeps = sorted.map((item) => (item.value / total) * 360)
    let nextAngle = 90
    const arcs = []
    for (const [index, item] of sorted.entries()) {
      const sweep = sweeps[index]
      const from = nextAngle
      nextAngle -= sweep
      const before = sweeps[(index + sweeps.length - 1) % sweeps.length]
      const after = sweeps[(index + 1) % sweeps.length]
      const gapStart = sorted.length > 1 ? Math.min(1.7, before * 0.3, sweep * 0.3) / 2 : 0
      const gapEnd = sorted.length > 1 ? Math.min(1.7, after * 0.3, sweep * 0.3) / 2 : 0
      const angle = -(from - sweep / 2) * Math.PI / 180
      arcs.push({ item, startAngle: from - gapStart, endAngle: nextAngle + gapEnd, angle, sweep })
    }
    return arcs
  }, [items])
  const selected = segments.find(({ item }) => item.key === selectedKey) ?? segments[0]
  const active = segments.find(({ item }) => item.key === (hoveredKey ?? focusedKey)) ?? selected

  return (
    <Card className="@container min-w-0">
      <CardHeader>
        <CardTitle className="text-sm">{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid items-center justify-items-center gap-4 @min-[390px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @min-[390px]:gap-5">
        <div className="relative aspect-square w-full max-w-[224px]">
          <svg viewBox="0 0 240 240" className="block h-full w-full overflow-visible" aria-hidden>
            <defs>
              {segments.map(({ item }, index) => (
                <radialGradient
                  key={item.key}
                  id={`${gradientId}-${index}`}
                  gradientUnits="userSpaceOnUse"
                  cx={CENTER}
                  cy={CENTER}
                  r={OUTER}
                >
                  <stop offset={INNER / OUTER} stopColor={`color-mix(in oklab, ${item.color} 76%, #111216)`} />
                  <stop offset=".83" stopColor={item.color} />
                  <stop offset="1" stopColor={`color-mix(in oklab, ${item.color} 75%, white)`} />
                </radialGradient>
              ))}
            </defs>
            {segments.length === 0 ? (
              <circle cx={CENTER} cy={CENTER} r={(OUTER + INNER) / 2} fill="none" stroke="var(--muted)" strokeWidth={OUTER - INNER} />
            ) : null}
            {segments.map(({ item, startAngle, endAngle, angle, sweep }, index) => {
              const isActive = item.key === active?.item.key
              const moved = isActive && segments.length > 1
              const fill = `url(#${gradientId}-${index})`
              return (
                <g
                  key={item.key}
                  className="pointer-events-none transition-[transform,opacity,filter] duration-250 ease-out motion-reduce:transition-none"
                  style={{
                    transform: moved ? `translate(${4.5 * Math.cos(angle)}px, ${4.5 * Math.sin(angle)}px)` : undefined,
                    opacity: isActive ? 1 : 0.8,
                    filter: isActive ? `drop-shadow(0 0 5px color-mix(in oklab, ${item.color} 32%, transparent))` : undefined,
                  }}
                >
                  {segments.length === 1 ? (
                    <circle cx={CENTER} cy={CENTER} r={(OUTER + INNER) / 2} fill="none" stroke={fill} strokeWidth={OUTER - INNER} />
                  ) : (
                    <Sector
                      cx={CENTER}
                      cy={CENTER}
                      innerRadius={INNER}
                      outerRadius={OUTER}
                      startAngle={startAngle}
                      endAngle={endAngle}
                      cornerRadius={Math.min(3, sweep / 5)}
                      fill={fill}
                    />
                  )}
                </g>
              )
            })}
            {segments.length > 1 ? segments.map(({ item, startAngle, endAngle }) => (
              <Sector
                key={item.key}
                cx={CENTER}
                cy={CENTER}
                innerRadius={INNER - 4}
                outerRadius={OUTER + 6}
                startAngle={startAngle}
                endAngle={endAngle}
                fill="transparent"
                className="cursor-pointer"
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") setHoveredKey(item.key)
                }}
                onPointerLeave={() => setHoveredKey(null)}
                onClick={() => setSelectedKey(item.key)}
              />
            )) : null}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1">
            <p className="text-3xl font-semibold leading-none tracking-tight tabular-nums">
              {active ? <AnimatedShare value={active.item.percent} /> : "—"}
            </p>
            <p className="line-clamp-2 max-w-[52%] break-words text-center text-xs leading-tight text-muted-foreground">
              {active?.item.name ?? "Нет данных"}
            </p>
          </div>
        </div>

        {segments.length > 0 ? (
          <ul className="cabinet-scroll max-h-56 w-full min-w-0 space-y-0.5 overflow-y-auto p-1">
            {segments.map(({ item }) => (
              <li key={item.key}>
                <button
                  type="button"
                  aria-pressed={selected?.item.key === item.key}
                  aria-label={`${item.name}, ${item.value.toLocaleString("ru-RU")} прослушиваний, ${formatMusicStatsShare(item.percent)}`}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") setHoveredKey(item.key)
                  }}
                  onPointerLeave={() => setHoveredKey(null)}
                  onFocus={(event) => {
                    if (event.currentTarget.matches(":focus-visible")) setFocusedKey(item.key)
                  }}
                  onBlur={() => setFocusedKey(null)}
                  onClick={() => setSelectedKey(item.key)}
                  className={cn(
                    "grid min-h-9 w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors duration-250 focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none",
                    active?.item.key === item.key ? "bg-muted/55 text-foreground" : "text-muted-foreground",
                  )}
                >
                  <span className="size-2.5 rounded-full ring-1 ring-inset ring-foreground/10" style={{ backgroundColor: item.color }} />
                  <span className="min-w-0 break-words">{item.name}</span>
                  <span className="whitespace-nowrap font-medium tabular-nums">{formatMusicStatsShare(item.percent)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-center text-sm text-muted-foreground @min-[390px]:text-left">{emptyLabel}</p>
        )}
      </CardContent>
    </Card>
  )
}
