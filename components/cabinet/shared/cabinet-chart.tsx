"use client"

import type { ComponentProps } from "react"
import { CartesianGrid } from "recharts"
import { cn } from "@/lib/utils"

/** Общий «атмосферный» стиль area/line-графиков кабинета (как в аналитике смартлинка). */

export const CABINET_CHART_MARGIN = { left: 4, right: 8, top: 8, bottom: 0 } as const

export const CABINET_AREA_STROKE_WIDTH = 2.5
export const CABINET_LINE_STROKE_WIDTH = 2.5

export const CABINET_CHART_PANEL_CLASS =
  "rounded-2xl border border-border/70 bg-card/30"

export const cabinetChartTooltipCursor = {
  stroke: "hsl(var(--muted-foreground))",
  strokeOpacity: 0.25,
} as const

type GridProps = ComponentProps<typeof CartesianGrid>

/** Тихая горизонтальная пунктирная сетка. */
export function CabinetChartGrid({
  className,
  vertical = false,
  strokeDasharray = "3 6",
  ...props
}: GridProps) {
  return (
    <CartesianGrid
      vertical={vertical}
      strokeDasharray={strokeDasharray}
      className={cn("stroke-border/60", className)}
      {...props}
    />
  )
}

type AreaGradientProps = {
  id: string
  /** CSS color или `var(--color-*)` из ChartConfig */
  color: string
  topOpacity?: number
  bottomOpacity?: number
}

/** Вертикальный градиент под area-кривой. */
export function CabinetAreaGradient({
  id,
  color,
  topOpacity = 0.28,
  bottomOpacity = 0.02,
}: AreaGradientProps) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor={color} stopOpacity={topOpacity} />
      <stop offset="100%" stopColor={color} stopOpacity={bottomOpacity} />
    </linearGradient>
  )
}

/** Общие props для Area (кривая + заливка по id градиента). */
export function cabinetAreaSeriesProps(fillId: string) {
  return {
    type: "monotone" as const,
    strokeWidth: CABINET_AREA_STROKE_WIDTH,
    fill: `url(#${fillId})`,
    dot: false as const,
    activeDot: { r: 4 },
  }
}

/** Общие props для Line. */
export function cabinetLineSeriesProps() {
  return {
    type: "monotone" as const,
    strokeWidth: CABINET_LINE_STROKE_WIDTH,
    dot: false as const,
    activeDot: { r: 4 },
  }
}
