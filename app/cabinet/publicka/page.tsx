"use client"

import { cabinetPageTitleClass } from "@/components/cabinet/shared/page-header"
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { toast } from "sonner"
import { Building2, BarChart3 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/cabinet/shared/empty-state"
import { Spinner } from "@/components/ui/spinner"
import { BusinessMusicOrderDialog } from "@/components/cabinet/publicka/business-music-order-dialog"
import {
  PUBLICKA_RATE_RUB,
  PUBLICKA_STATUS_LABELS,
  type PublickaPlacementView,
  type PublickaStatsResponse,
} from "@/lib/publicka-shared"
import { cn } from "@/lib/utils"

const STATUS_TONE: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-300",
  active: "bg-emerald-500/15 text-emerald-300",
  paused: "bg-zinc-500/15 text-zinc-300",
  rejected: "bg-red-500/15 text-red-300",
}

function CabinetPublickaPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const paymentHandledRef = useRef(false)
  const [placements, setPlacements] = useState<PublickaPlacementView[]>([])
  const [stats, setStats] = useState<PublickaStatsResponse | null>(null)
  const [loading, setLoading] = useState(true)

  const loadData = useCallback(async () => {
    try {
      const [pRes, sRes] = await Promise.all([
        fetch("/api/cabinet/publicka/placements", { credentials: "include" }),
        fetch("/api/cabinet/publicka/stats", { credentials: "include" }),
      ])
      if (pRes.ok) {
        const data = (await pRes.json()) as { placements?: PublickaPlacementView[] }
        setPlacements(data.placements ?? [])
      }
      if (sRes.ok) {
        setStats((await sRes.json()) as PublickaStatsResponse)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    const paymentState = searchParams.get("payment")
    const orderId = searchParams.get("orderId")
    if (paymentState !== "return" || !orderId || paymentHandledRef.current) return
    paymentHandledRef.current = true
    void (async () => {
      try {
        const res = await fetch(
          `/api/cabinet/payments/order-status?orderId=${encodeURIComponent(orderId)}`,
          { credentials: "include" }
        )
        const data = await res.json().catch(() => ({}))
        if (data.status === "paid") {
          toast.success("Оплата прошла успешно. Заказ принят в работу.")
          await loadData()
        } else if (data.status === "failed") {
          toast.error("Оплата не завершена")
        }
      } catch {
        toast.error("Не удалось проверить статус оплаты")
      } finally {
        router.replace("/cabinet/publicka")
      }
    })()
  }, [searchParams, router, loadData])

  const summary = useMemo(
    () => ({
      plays: stats?.totalPlays ?? 0,
      earnings: stats?.earningsRub ?? 0,
      count: placements.length,
    }),
    [stats, placements.length]
  )

  return (
    <div className="w-full max-w-none space-y-6">
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <h1 className={cabinetPageTitleClass}>Музыка для бизнеса</h1>
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
            <BusinessMusicOrderDialog onPaidFromBalance={() => void loadData()} />
            <Button variant="outline" asChild>
              <Link href="/cabinet/music-stats?tab=publicka">
                <BarChart3 className="size-4" />
                Статистика
              </Link>
            </Button>
          </div>
        </div>
        <div className="w-full space-y-1 text-sm text-muted-foreground">
          <p>
            Воспроизведение в общественных местах. Ваши треки попадут в плейлисты для ресторанов, кафе,
            торговых центров и других общественных заведений России и стран СНГ.
          </p>
          <p>
            Ставка{" "}
            {PUBLICKA_RATE_RUB.toLocaleString("ru-RU", { minimumFractionDigits: 2 })} ₽ за
            прослушивание. Начисления попадают в роялти (Финансы).
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="gap-1 py-3">
              <CardHeader className="px-4 pb-0 pt-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Треков
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pt-0 text-xl font-bold tabular-nums leading-none">
                {summary.count}
              </CardContent>
            </Card>
            <Card className="gap-1 py-3">
              <CardHeader className="px-4 pb-0 pt-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Прослушивания
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pt-0 text-xl font-bold tabular-nums leading-none">
                {summary.plays.toLocaleString("ru-RU")}
              </CardContent>
            </Card>
            <Card className="gap-1 py-3">
              <CardHeader className="px-4 pb-0 pt-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Заработано
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pt-0 text-xl font-bold tabular-nums leading-none">
                {summary.earnings.toLocaleString("ru-RU", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{" "}
                ₽
              </CardContent>
            </Card>
          </div>

          {placements.length === 0 ? (
            <EmptyState
              title="Треков пока нет"
              description="Оформите заявку на размещение - после проверки менеджером трек будет добавлен в плейлист и появится здесь"
              icon={Building2}
              action={
                <BusinessMusicOrderDialog
                  triggerLabel="Разместить"
                  onPaidFromBalance={() => void loadData()}
                />
              }
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {placements.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-border bg-card/40 p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{p.title}</p>
                      <p className="text-sm text-muted-foreground truncate">{p.artist}</p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-md px-2 py-0.5 text-xs font-medium",
                        STATUS_TONE[p.status] ?? STATUS_TONE.pending
                      )}
                    >
                      {PUBLICKA_STATUS_LABELS[p.status]}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm tabular-nums">
                    <span className="text-muted-foreground">
                      {p.totalPlays.toLocaleString("ru-RU")} прослушиваний
                    </span>
                    <span className="font-medium">
                      {p.earningsRub.toLocaleString("ru-RU", {
                        minimumFractionDigits: 2,
                      })}{" "}
                      ₽
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default function CabinetPublickaPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      }
    >
      <CabinetPublickaPageInner />
    </Suspense>
  )
}
