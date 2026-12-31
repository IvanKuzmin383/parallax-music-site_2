"use client"

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { Minus, Plus, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatMusicStatsShare } from "@/components/cabinet/stats/music-stats-distribution"
import type { MusicStatsCountry } from "@/lib/music-stats-geography"
import { cn } from "@/lib/utils"

type Position = [number, number]
type Polygon = Position[][]
type Feature = {
  id: string
  properties: { code: string | null; name: string }
  geometry:
    | { type: "Polygon"; coordinates: Polygon }
    | { type: "MultiPolygon"; coordinates: Polygon[] }
    | { type: "Point"; coordinates: Position }
}
type Shape = { id: string; code: string | null; name: string } & (
  | { kind: "area"; path: string }
  | { kind: "point"; position: Position }
)
type MapView = { zoom: number; x: number; y: number }
type MapPointer = { id: PointerEvent<SVGSVGElement>["pointerId"]; x: number; y: number; offsetX: number; offsetY: number }

const WIDTH = 1000
const HEIGHT = 500
const INITIAL_VIEW = { zoom: 1, x: 0, y: 0 }
const MAX_ZOOM = 4
const PREVIEW_SIZE = 9
const EMPTY_FILL = "color-mix(in oklab, var(--muted-foreground) 25%, var(--background))"
const BOUNDARY = "color-mix(in oklab, var(--muted-foreground) 45%, var(--background))"
const BLUE = "#2563eb"

// Equal Earth projection, using the published polynomial coefficients.
function project([longitude, latitude]: Position): Position {
  const toRadians = Math.PI / 180
  const latitudeTerm = Math.asin((Math.sqrt(3) / 2) * Math.sin(latitude * toRadians))
  const squared = latitudeTerm ** 2
  const sixth = squared ** 3
  const vertical = latitudeTerm * (1.340264 - 0.081106 * squared + sixth * (0.000893 + 0.003796 * squared))
  const derivative = 1.340264 - 3 * 0.081106 * squared + sixth * (7 * 0.000893 + 9 * 0.003796 * squared)
  const horizontal = longitude * toRadians * Math.cos(latitudeTerm) / ((Math.sqrt(3) / 2) * derivative)
  return [WIDTH / 2 + horizontal * 178, HEIGHT / 2 - vertical * 178]
}

function shapeFromFeature({ id, properties, geometry }: Feature): Shape {
  const base = { id, ...properties }
  if (geometry.type === "Point") {
    return { ...base, kind: "point", position: project(geometry.coordinates) }
  }
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates
  const path = polygons.flatMap((polygon) => polygon.map((ring) => {
    const points = ring.map((point) => project(point).map((value) => value.toFixed(2)).join(","))
    return `M${points.join("L")}Z`
  })).join("")
  return { ...base, kind: "area", path }
}

function intensityFill(fraction: number) {
  const intensity = 28 + Math.sqrt(Math.min(1, Math.max(0, fraction))) * 72
  return `color-mix(in oklab, ${BLUE} ${intensity}%, ${EMPTY_FILL})`
}

function clampView(view: MapView): MapView {
  const limitX = (view.zoom - 1) * WIDTH / 2
  const limitY = (view.zoom - 1) * HEIGHT / 2
  return {
    zoom: view.zoom,
    x: Math.min(limitX, Math.max(-limitX, view.x)),
    y: Math.min(limitY, Math.max(-limitY, view.y)),
  }
}

function resolvePointer(event: PointerEvent<SVGSVGElement>): Position | null {
  const svg = event.currentTarget
  const matrix = svg.getScreenCTM()
  if (!matrix) return null
  const point = svg.createSVGPoint()
  point.x = event.clientX
  point.y = event.clientY
  const result = point.matrixTransform(matrix.inverse())
  return [result.x, result.y]
}

export function MusicStatsWorldMap({
  countries,
  unknown,
  unknownPercent,
}: {
  countries: MusicStatsCountry[]
  unknown: number
  unknownPercent: number
}) {
  const [shapes, setShapes] = useState<Shape[]>([])
  const [loadError, setLoadError] = useState(false)
  const [view, setView] = useState<MapView>(INITIAL_VIEW)
  const [dragging, setDragging] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hovered, setHovered] = useState<{ id: string; left: number; top: number } | null>(null)
  const mapRef = useRef<HTMLDivElement>(null)
  const drag = useRef<MapPointer | null>(null)
  const dragged = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    // Natural Earth 5.1.2 public-domain Admin 0 country polygons and tiny-country points.
    void fetch("/maps/natural-earth-world-110m.geojson", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Map unavailable")
        const { features } = (await response.json()) as { features: Feature[] }
        if (!controller.signal.aborted) setShapes(features.map(shapeFromFeature))
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true)
      })
    return () => controller.abort()
  }, [])

  const statsByCode = useMemo(() => new Map(countries.flatMap((country) =>
    country.code ? [[country.code, country] as const] : [],
  )), [countries])
  const shapesByCode = useMemo(() => new Map(shapes.flatMap((shape) =>
    shape.code ? [[shape.code, shape] as const] : [],
  )), [shapes])
  const shapeById = useMemo(() => new Map(shapes.map((shape) => [shape.id, shape])), [shapes])
  const maxShare = countries.find((country) => country.code && shapesByCode.has(country.code))?.percent ?? 0
  const active = shapeById.get(hovered?.id ?? selectedId ?? "")
  const activeStats = active?.code ? statsByCode.get(active.code) : undefined

  function changeZoom(factor: number) {
    setHovered(null)
    setView((previous) => {
      const zoom = Math.max(1, Math.min(MAX_ZOOM, previous.zoom * factor))
      return clampView({ zoom, x: previous.x * zoom / previous.zoom, y: previous.y * zoom / previous.zoom })
    })
  }

  function showTooltip(event: PointerEvent<SVGElement>) {
    if (event.pointerType !== "mouse" || drag.current?.id === event.pointerId) return
    const id = event.target instanceof SVGElement ? event.target.dataset.countryId : undefined
    if (!id) return
    const bounds = mapRef.current?.getBoundingClientRect()
    if (!bounds) return
    setHovered({
      id,
      left: Math.max(8, Math.min(event.clientX - bounds.left + 12, bounds.width - 188)),
      top: Math.max(50, Math.min(event.clientY - bounds.top + 12, bounds.height - 96)),
    })
  }

  function startDrag(event: PointerEvent<SVGSVGElement>) {
    dragged.current = false
    if (view.zoom <= 1 || event.button !== 0 || !event.isPrimary) return
    const point = resolvePointer(event)
    if (!point) return
    drag.current = { id: event.pointerId, x: point[0], y: point[1], offsetX: view.x, offsetY: view.y }
  }

  function moveDrag(event: PointerEvent<SVGSVGElement>) {
    const start = drag.current
    if (!start || start.id !== event.pointerId) return
    const point = resolvePointer(event)
    if (!point) return
    const dx = point[0] - start.x
    const dy = point[1] - start.y
    if (!dragged.current && Math.hypot(dx, dy) < 6) return
    if (!dragged.current) {
      dragged.current = true
      event.currentTarget.setPointerCapture(event.pointerId)
      setHovered(null)
      setDragging(true)
    }
    setView((previous) => clampView({ ...previous, x: start.offsetX + dx, y: start.offsetY + dy }))
  }

  function stopDrag() {
    drag.current = null
    setDragging(false)
  }

  function selectCountry(event: React.MouseEvent<SVGElement>) {
    const id = event.target instanceof SVGElement ? event.target.dataset.countryId : undefined
    if (id && !dragged.current) setSelectedId((previous) => previous === id ? null : id)
  }

  function renderShape(shape: Shape, outline = false) {
    const entry = shape.code ? statsByCode.get(shape.code) : undefined
    const fill = entry && maxShare ? intensityFill(entry.percent / maxShare) : EMPTY_FILL
    const shared = {
      "data-country-id": outline ? undefined : shape.id,
      fill: outline ? "none" : fill,
      stroke: outline ? "color-mix(in oklab, var(--foreground) 75%, #60a5fa)" : BOUNDARY,
      strokeWidth: outline ? 1.5 : 0.65,
      vectorEffect: "non-scaling-stroke" as const,
      className: outline
        ? "pointer-events-none"
        : "cursor-pointer transition-[fill,stroke,filter] duration-250 ease-out motion-reduce:transition-none",
      style: !outline && active?.id === shape.id ? { filter: "brightness(1.23)" } : undefined,
    }
    const key = outline ? "active-outline" : shape.id
    return shape.kind === "area" ? (
      <path key={key} d={shape.path} fillRule="evenodd" {...shared} />
    ) : (
      <circle key={key} cx={shape.position[0]} cy={shape.position[1]} r={5 / view.zoom} {...shared} />
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">География прослушиваний</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div ref={mapRef} className="relative isolate aspect-[2/1] min-h-56 overflow-hidden rounded-xl bg-muted/35">
          {shapes.length > 0 ? (
            <>
              <svg
                viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                role="img"
                aria-label="Карта долей прослушиваний по странам"
                tabIndex={view.zoom > 1 ? 0 : undefined}
                className={cn(
                  "block h-full w-full select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                  view.zoom > 1 ? "touch-none" : "touch-pan-y",
                  dragging && "cursor-grabbing [&_path]:cursor-grabbing [&_circle]:cursor-grabbing",
                )}
                onKeyDown={(event) => {
                  if (view.zoom <= 1) return
                  const step = 54
                  const offsets: Record<string, Position> = {
                    ArrowLeft: [step, 0],
                    ArrowRight: [-step, 0],
                    ArrowUp: [0, step],
                    ArrowDown: [0, -step],
                  }
                  const offset = offsets[event.key]
                  if (!offset) return
                  event.preventDefault()
                  setHovered(null)
                  setView((previous) => clampView({ ...previous, x: previous.x + offset[0], y: previous.y + offset[1] }))
                }}
                onPointerDown={startDrag}
                onPointerMove={moveDrag}
                onPointerUp={stopDrag}
                onPointerCancel={stopDrag}
                onLostPointerCapture={stopDrag}
                onPointerLeave={() => {
                  setHovered(null)
                  if (!dragged.current) stopDrag()
                }}
              >
                <g
                  transform={`translate(${WIDTH / 2 + view.x},${HEIGHT / 2 + view.y}) scale(${view.zoom}) translate(${-WIDTH / 2},${-HEIGHT / 2})`}
                  onPointerOver={showTooltip}
                  onPointerOut={() => setHovered(null)}
                  onClick={selectCountry}
                >
                  {shapes.map((shape) => renderShape(shape))}
                  {active ? renderShape(active, true) : null}
                </g>
              </svg>
              <div className="absolute right-2 top-2 flex items-center gap-1">
                <Button type="button" size="icon-sm" variant="secondary" aria-label="Уменьшить карту" title="Уменьшить" disabled={view.zoom <= 1} onClick={() => changeZoom(1 / 1.4)}>
                  <Minus className="size-4" aria-hidden />
                </Button>
                <Button type="button" size="icon-sm" variant="secondary" aria-label="Увеличить карту" title="Увеличить" disabled={view.zoom >= MAX_ZOOM} onClick={() => changeZoom(1.4)}>
                  <Plus className="size-4" aria-hidden />
                </Button>
                <Button type="button" size="icon-sm" variant="secondary" aria-label="Сбросить положение карты" title="Сбросить положение" disabled={view.zoom === 1} onClick={() => {
                  setHovered(null)
                  setView(INITIAL_VIEW)
                }}>
                  <RotateCcw className="size-3.5" aria-hidden />
                </Button>
              </div>
              {active ? (
                <div
                  className={cn(
                    "pointer-events-none absolute grid w-[180px] gap-1 rounded-lg border border-border bg-popover px-3 py-2 text-xs",
                    hovered ? "" : "bottom-2 left-2",
                  )}
                  style={hovered ? { left: hovered.left, top: hovered.top } : undefined}
                >
                  <span className="font-semibold">{activeStats?.name ?? active.name}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {(activeStats?.value ?? 0).toLocaleString("ru-RU")} прослуш. · {formatMusicStatsShare(activeStats?.percent ?? 0)}
                  </span>
                </div>
              ) : null}
            </>
          ) : (
            <p className="absolute inset-0 grid place-items-center px-4 text-center text-sm text-muted-foreground">
              {loadError ? "Карта временно недоступна" : "Загрузка карты…"}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Доля среди прослушиваний с указанной страной</span>
          {maxShare > 0 ? (
            <div className="flex items-center gap-2 tabular-nums">
              <span>0%</span>
              <span className="flex overflow-hidden rounded-sm" aria-hidden>
                {[EMPTY_FILL, ...[0.1, 0.3, 0.6, 1].map(intensityFill)].map((color) => (
                  <span key={color} className="h-2 w-5" style={{ backgroundColor: color }} />
                ))}
              </span>
              <span>{formatMusicStatsShare(maxShare)}</span>
            </div>
          ) : null}
        </div>

        {countries.length > 0 ? (
          <ul className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
            {(expanded ? countries : countries.slice(0, PREVIEW_SIZE)).map((country) => {
              const shape = country.code ? shapesByCode.get(country.code) : undefined
              const content = (
                <>
                  <span className="min-w-0 break-words font-medium">{country.name}</span>
                  <span className="whitespace-nowrap text-muted-foreground tabular-nums" aria-label={`${country.value.toLocaleString("ru-RU")} прослушиваний`}>
                    {country.value.toLocaleString("ru-RU")}
                  </span>
                  <span className="min-w-[4ch] whitespace-nowrap text-right text-muted-foreground tabular-nums">{formatMusicStatsShare(country.percent)}</span>
                </>
              )
              const rowClass = "grid min-h-9 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-border/50 py-1 text-left text-xs"
              return (
                <li key={country.key} className="min-w-0">
                  {shape ? (
                    <button
                      type="button"
                      aria-pressed={selectedId === shape.id}
                      className={cn(rowClass, "cursor-pointer hover:text-primary", selectedId === shape.id && "text-primary")}
                      onClick={() => {
                        setHovered(null)
                        setSelectedId((id) => id === shape.id ? null : shape.id)
                      }}
                    >
                      {content}
                    </button>
                  ) : <div className={rowClass}>{content}</div>}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Нет прослушиваний с указанной страной за этот период</p>
        )}
        {countries.length > PREVIEW_SIZE ? (
          <button type="button" aria-expanded={expanded} className="cursor-pointer text-sm font-medium hover:text-primary" onClick={() => setExpanded(!expanded)}>
            {expanded ? "Свернуть список" : `Все страны (${countries.length})`}
          </button>
        ) : null}
        {unknown > 0 ? (
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border/50 pt-3 text-xs">
            <span className="font-medium">Unknown <span className="font-normal text-muted-foreground">· страна не определена</span></span>
            <span className="text-muted-foreground tabular-nums">
              {unknown.toLocaleString("ru-RU")} прослуш. · {formatMusicStatsShare(unknownPercent)} от всех данных по странам
            </span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
