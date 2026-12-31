"use client"

import { useCabinetReleases } from "@/lib/cabinet/hooks/use-cabinet-releases"
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import { formatSubscriptionDay } from "@/lib/moscow-time"
import { ArrowLeft, Check, Crown, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { listCabinetPlanCards } from "@/lib/cabinet-subscription-catalog"
import { isPlanId, subscriptionNameToPlanId, type PlanId } from "@/lib/plan-pricing"
import {
  FIX_PACK_PRICE_TIER_1_RUB,
  FIX_PACK_PRICE_TIER_3_RUB,
} from "@/lib/fix-pack-pricing"
import { useCabinetSession } from "@/lib/cabinet/hooks/use-cabinet-session"
import { useCabinetSubscription } from "@/components/cabinet/subscription/cabinet-subscription-provider"
import { CabinetSubscriptionAutopayPanel } from "@/components/cabinet/subscription/cabinet-subscription-autopay-panel"
import { CabinetSubscriptionExpiredBanner } from "@/components/cabinet/subscription/cabinet-subscription-expired-banner"
import { PurchaseTracksDialog } from "@/components/purchase-tracks-dialog"
import { getSubscriptionPlanPurchaseBlockReason } from "@/lib/subscription-plan-eligibility"
import { trackGoal } from "@/lib/analytics"

export function CabinetSubscriptionHub() {
  const plans = useMemo(() => listCabinetPlanCards(), [])
  const { user, refresh: refreshSession } = useCabinetSession()
  const { tracks: planTracks, loading, reload } = useCabinetReleases("tracks")
  const { openCheckout } = useCabinetSubscription()
  const search = useSearchParams()
  const [purchase] = useState(() => ({
    plan: search.get("buy"),
    period: search.get("period"),
    tracks: search.get("tracks") ?? undefined,
  }))
  const [fixDialogOpen, setFixDialogOpen] = useState<boolean | null>(null)
  const buyHandledRef = useRef(false)

  const renewPlanId = subscriptionNameToPlanId(user?.subscriptionName)
  const slots = user?.artistSubscriptions ?? []
  const expiresLabel =
    user?.subscriptionExpiresAt && user.subscriptionName !== "Fix"
      ? formatSubscriptionDay(user.subscriptionExpiresAt)
      : null

  // При нескольких артистах сервер проверит лимит после выбора слота в диалоге.
  const planBlockReason = (planId: PlanId) =>
    slots.length > 1 ? null : getSubscriptionPlanPurchaseBlockReason(planId, planTracks)
  const startCheckout = (planId: PlanId, period?: "month" | "year", trigger?: HTMLElement, slotId?: string) => {
    const block = planBlockReason(planId)
    if (block) {
      toast.error(block)
      return
    }
    trackGoal("plan_checkout_start", { plan: planId, ...(period ? { period } : {}) })
    // У прямой ссылки нет кнопки-инициатора. После закрытия вернёмся к выбранному тарифу.
    openCheckout({ planId, period, slotId }, trigger ?? document.getElementById(`cabinet-checkout-${planId}`))
  }

  const isOnFix = user?.subscriptionName === "Fix"
  const hasOtherSubscription =
    !!user?.subscriptionName && user.subscriptionName !== "Fix"

  const fixBlockedMessage = "На аккаунте уже есть подписка. Для тарифа Fix нужен другой email или обратитесь в поддержку."
  const onFixSelect = () => {
    if (hasOtherSubscription) {
      toast.error(fixBlockedMessage)
      return
    }
    setFixDialogOpen(true)
  }

  // Ссылку после входа обрабатываем один раз. Вручную открытый Fix всегда начинается с обычных настроек.
  const handlePurchase = useEffectEvent((plan: string) => {
    if (plan === "fix") {
      if (hasOtherSubscription) toast.error(fixBlockedMessage)
    } else if (isPlanId(plan)) {
      startCheckout(plan, purchase.period === "month" ? "month" : "year")
    }
  })

  useEffect(() => {
    if (loading || !purchase.plan || buyHandledRef.current) return
    buyHandledRef.current = true
    const url = new URL(window.location.href)
    for (const key of ["buy", "period", "tracks"]) url.searchParams.delete(key)
    window.history.replaceState(null, "", url)
    handlePurchase(purchase.plan)
  }, [loading, purchase.plan])

  return (
    <div className="w-full max-w-none space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href="/cabinet/settings?tab=profile">
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            К настройкам
          </Link>
        </Button>
      </div>

      <div>
        <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Подписка и тарифы</h1>
      </div>

      <CabinetSubscriptionExpiredBanner />

      <div className="grid gap-3 md:grid-cols-2 md:items-stretch">
        <Card className="h-full gap-0 border-0 bg-muted/20 py-0 shadow-none">
          <CardContent className="flex h-full flex-wrap items-center justify-between gap-3 px-4 py-3">
            {loading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Загрузка…
              </div>
            ) : (
              <>
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-semibold leading-none">
                    <Crown className="h-4 w-4 shrink-0 text-primary" />
                    <span className="truncate">
                      {user?.subscriptionName
                        ? `Тариф ${user.subscriptionName}`
                        : "Тариф не выбран"}
                    </span>
                  </p>
                  {expiresLabel ? (
                    <p className="mt-1.5 pl-6 text-xs text-muted-foreground">
                      Действует до {expiresLabel}
                    </p>
                  ) : user?.subscriptionName === "Fix" ? (
                    <p className="mt-1.5 pl-6 text-xs text-muted-foreground">
                      Пакет Fix - без календарной подписки
                    </p>
                  ) : (
                    <p className="mt-1.5 pl-6 text-xs text-muted-foreground">
                      Выберите тариф ниже, чтобы загружать релизы
                    </p>
                  )}
                </div>
                {renewPlanId ? (
                  <Button type="button" size="sm" onClick={(event) => startCheckout(renewPlanId, undefined, event.currentTarget, user?.primaryArtistSlotId)}>
                    Продлить
                  </Button>
                ) : null}
              </>
            )}
          </CardContent>
        </Card>

        <CabinetSubscriptionAutopayPanel
          subscriptionName={user?.subscriptionName}
          variant="card"
          className="h-full"
        />
      </div>

      {slots.length > 1 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Слоты артистов</h2>
          <ul className="divide-y rounded-xl bg-muted/20 px-4">
            {slots.map((slot, i) => {
              const plan = subscriptionNameToPlanId(slot.subscriptionName)
              return (
                <li key={slot.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium [overflow-wrap:anywhere]">{slot.artistName || `Свободный слот ${i + 1}`}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {slot.subscriptionName}
                      {slot.subscriptionExpiresAt ? ` до ${formatSubscriptionDay(slot.subscriptionExpiresAt)}` : ""}
                      {slot.id === user?.primaryArtistSlotId ? " · Основной" : ""}
                    </p>
                  </div>
                  {plan && (
                    <Button type="button" size="sm" variant="outline"
                      onClick={(event) => startCheckout(plan, undefined, event.currentTarget, slot.id)}>
                      Продлить
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <div>
        <h2 className="text-lg font-semibold">Тарифы</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Подписка - помесячно или за год со скидкой. Fix - пакет треков без календарной подписки.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        {plans.map((plan) => {
          const isCurrent =
            !!user?.subscriptionName &&
            user.subscriptionName.toLowerCase() === plan.title.toLowerCase()
          const planBlock = planBlockReason(plan.id)
          return (
            <Card
              key={plan.id}
              className={cn(
                "relative flex flex-col border-0 shadow-none transition-colors duration-200",
                "hover:bg-muted/30",
                plan.popular && "bg-primary/[0.06]",
                isCurrent && "bg-primary/10",
                planBlock && "opacity-80"
              )}
            >
              {plan.popular ? (
                <span className="absolute -top-2.5 left-4 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-foreground">
                  Популярный
                </span>
              ) : null}
              <CardHeader className="pb-2 pt-5">
                <CardTitle className="text-lg">{plan.title}</CardTitle>
                <p className="text-sm text-muted-foreground">{plan.subtitle}</p>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <div>
                  <p className="text-3xl font-semibold tabular-nums">
                    {plan.priceMonth.toLocaleString("ru-RU")} ₽
                    <span className="ml-1 text-sm font-normal text-muted-foreground">/мес</span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    от {plan.priceYearMonthly.toLocaleString("ru-RU")} ₽/мес при оплате за год
                  </p>
                </div>
                <p className="flex gap-2 text-sm text-muted-foreground">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{plan.limitLabel}</span>
                </p>
                {planBlock ? (
                  <p className="text-xs text-amber-600 dark:text-amber-400">{planBlock}</p>
                ) : null}
                <div className="mt-auto pt-2">
                  <Button
                    id={`cabinet-checkout-${plan.id}`}
                    type="button"
                    className="w-full"
                    variant={isCurrent ? "default" : "outline"}
                    disabled={Boolean(planBlock)}
                    title={planBlock ?? undefined}
                    onClick={() => startCheckout(plan.id)}
                  >
                    {planBlock ? "Недоступно" : isCurrent ? "Продлить" : "Выбрать"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        })}

        <Card
          className={cn(
            "relative flex flex-col border-0 shadow-none transition-colors duration-200",
            "hover:bg-muted/30",
            isOnFix && "bg-primary/10",
          )}
        >
          <CardHeader className="pb-2 pt-5">
            <CardTitle className="text-lg">Fix</CardTitle>
            <p className="text-sm text-muted-foreground">Без ежемесячной подписки</p>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-4">
            <div>
              <p className="text-3xl font-semibold tabular-nums">
                от {FIX_PACK_PRICE_TIER_3_RUB.toLocaleString("ru-RU")} ₽
                <span className="ml-1 text-sm font-normal text-muted-foreground">/трек</span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {FIX_PACK_PRICE_TIER_1_RUB} ₽ за трек при заказе 1-5 шт., дальше дешевле
              </p>
            </div>
            <p className="flex gap-2 text-sm text-muted-foreground">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>Платите только за треки, без срока подписки</span>
            </p>
            <div className="mt-auto pt-2">
              <Button
                id="cabinet-checkout-fix"
                type="button"
                className="w-full"
                variant={isOnFix ? "default" : "outline"}
                disabled={hasOtherSubscription}
                title={
                  hasOtherSubscription
                    ? "Недоступно при активной подписке Start/Medium/Pro/Label"
                    : undefined
                }
                onClick={onFixSelect}
              >
                {isOnFix ? "Докупить треки" : hasOtherSubscription ? "Недоступно" : "Выбрать"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <PurchaseTracksDialog
        open={!hasOtherSubscription && (fixDialogOpen ?? (!loading && purchase.plan === "fix"))}
        onOpenChange={setFixDialogOpen}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          document.getElementById("cabinet-checkout-fix")?.focus()
        }}
        useFixPackPricing
        initialTracks={fixDialogOpen === null ? purchase.tracks : undefined}
        onPaid={() => {
          void refreshSession({ silent: true })
          void reload()
        }}
        title="Пакет Fix"
      />
    </div>
  )
}
