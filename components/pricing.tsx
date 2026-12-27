"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { PriceChoice } from "@/components/payments/price-choice"
import { useI18n } from "@/lib/i18n-context"
import { calculateTotalAmount, isPlanId, PLAN_PRICES } from "@/lib/plan-pricing"
import { calculateFixPackTotalRub, getFixPackUnitPriceRub, MAX_FIX_PACK_ORDER } from "@/lib/fix-pack-pricing"
import { cabinetAuthHref } from "@/components/cabinet/shared/service-landing-mode"
import { trackGoal } from "@/lib/analytics"
import { Check, Disc3 } from "lucide-react"

function formatPriceFromOrder(template: string, amount: number, locale: string): string {
  const formatted = amount.toLocaleString(locale === "en" ? "en-US" : "ru-RU")
  return template.replace("{amount}", formatted)
}

function PricingContent({ asPageHeader }: { asPageHeader: boolean }) {
  const { t, locale } = useI18n()
  const searchParams = useSearchParams()
  const billingMode = searchParams.get("billing") === "onetime" ? "onetime" : "subscription"
  const period = searchParams.get("period") === "month" ? "month" : "year"
  const setChoice = (key: "billing" | "period", value: string) => {
    const url = new URL(window.location.href)
    url.searchParams.set(key, value)
    window.history.replaceState(null, "", url.toString())
  }

  const { fixTiers, plans } = t.pricing
  const startMonthly = period === "year" ? PLAN_PRICES.start.priceYearMonthly : PLAN_PRICES.start.priceMonth
  const HeadingTag = asPageHeader ? "h1" : "h2"

  return (
    <section id="pricing" data-page-start={asPageHeader || undefined} className={asPageHeader ? "pb-12" : "py-24"}>
      <div data-page-width={asPageHeader || undefined} className={asPageHeader ? undefined : "container mx-auto px-4"}>
        <div className={asPageHeader ? "max-w-3xl mb-6" : "max-w-3xl mx-auto mb-5 text-center"}>
          <HeadingTag className={asPageHeader ? "mb-4" : "text-3xl md:text-5xl font-bold mb-2"}>
            <span className="text-foreground">{t.pricing.title}</span>{" "}
            <span className="text-primary">{t.pricing.titleHighlight}</span>
          </HeadingTag>
          <p className="text-sm md:text-base text-muted-foreground text-pretty">{t.pricing.description}</p>
        </div>

        {asPageHeader && (
          <noscript>
            <nav aria-label="Тарифы без JavaScript" className="mb-5 flex flex-wrap justify-center gap-4 text-sm underline">
              <a href="/pricing?billing=onetime#pricing">Разовый выпуск</a>
              <a href="/pricing?billing=subscription&period=month#pricing">Подписка на месяц</a>
              <a href="/pricing?billing=subscription&period=year#pricing">Подписка на год</a>
            </nav>
          </noscript>
        )}
        <div className={asPageHeader ? "mb-3 max-w-md" : "mx-auto mb-3 max-w-md"}>
          <PriceChoice
            legend={t.pricing.billingLabel}
            value={billingMode}
            options={[
              { value: "onetime", label: t.pricing.modeOnetime },
              { value: "subscription", label: t.pricing.modeSubscription },
            ]}
            onChange={(mode) => setChoice("billing", mode)}
          />
        </div>

        {billingMode === "onetime" ? (
          <>
            <p className={`text-sm text-muted-foreground mb-5 max-w-2xl ${asPageHeader ? "" : "mx-auto text-center"}`}>
              {t.pricing.onetimeIntro}
            </p>
            <div className={`grid md:grid-cols-3 gap-6 ${asPageHeader ? "" : "max-w-5xl mx-auto"}`}>
              {fixTiers.map((tier) => {
                const priceFrom = calculateFixPackTotalRub(tier.defaultTracks)
                const unitPrice = getFixPackUnitPriceRub(tier.defaultTracks)
                const discount = Math.round((1 - unitPrice / getFixPackUnitPriceRub(1)) * 100)
                return (
                  <Card
                    key={tier.id}
                    className={`py-5 px-4 sm:px-5 flex flex-col gap-0 transition-all duration-300 ${
                      tier.popular
                        ? "border-primary/50 bg-gradient-to-b from-primary/5 to-transparent dark:from-primary/10 dark:to-transparent"
                        : "bg-card border-border hover:border-primary"
                    }`}
                  >
                    <CardHeader className="text-left pb-4 px-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <CardTitle className="text-2xl font-bold">{tier.title}</CardTitle>
                        {tier.popular && (
                          <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-primary/20 text-foreground">
                            {t.pricing.popularBadge}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground mt-1">{tier.subtitle}</p>
                    </CardHeader>
                    <CardContent className="flex-1 flex flex-col px-0">
                      <div className="flex items-baseline gap-2 mb-6 flex-wrap">
                        {discount > 0 && (
                          <span className="text-sm font-medium text-green-400">
                            -{discount}%
                          </span>
                        )}
                        <span className="text-3xl font-bold">{unitPrice}</span>
                        <span className="text-muted-foreground text-sm">{t.pricing.perTrack}</span>
                      </div>
                      <p className="text-sm text-muted-foreground mb-6">
                        {formatPriceFromOrder(t.pricing.priceFromOrder, priceFrom, locale)}
                      </p>

                      <div className="space-y-3 mb-6 flex-1">
                        <div className="flex items-start gap-3 p-2 rounded-lg bg-background/50 border border-border">
                          <Disc3 className="h-5 w-5 text-primary mt-0.5 flex-shrink-0" />
                          <div>
                            <h3 className="font-semibold text-sm">Fix</h3>
                            <p className="text-muted-foreground text-xs">{t.pricing.fixPlanHint}</p>
                          </div>
                        </div>
                      </div>

                      <Button
                        size="lg"
                        variant={tier.popular ? "default" : "outline"}
                        className="w-full h-auto min-h-10 whitespace-normal px-3 py-2"
                        asChild
                      >
                        <Link
                          href={cabinetAuthHref(`/cabinet/subscription?buy=fix&tracks=${tier.defaultTracks}`, true)}
                          aria-label={`${t.pricing.fixCtaButton} Fix · ${tier.title}`}
                          onClick={() => trackGoal("cta_pricing_click", { location: "pricing", plan: "fix" })}
                        >
                          {t.pricing.fixCtaButton}
                        </Link>
                      </Button>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          </>
        ) : (
          <>
            <div className={asPageHeader ? "mb-3 max-w-xs" : "mx-auto mb-3 max-w-xs"}>
              <PriceChoice
                legend={t.pay.period}
                value={period}
                options={[
                  { value: "month", label: t.pricing.periodMonth },
                  { value: "year", label: t.pricing.periodYear },
                ]}
                onChange={(value) => setChoice("period", value)}
              />
            </div>
            <p className={`mb-5 text-sm text-muted-foreground ${asPageHeader ? "" : "text-center"}`} aria-live="polite">
              <strong className="text-foreground">Start · {startMonthly} {t.pricing.perMonth}</strong>
              {period === "year" && (
                <> · {formatPriceFromOrder(t.pricing.yearTotal, calculateTotalAmount("start", "year", 1), locale)}</>
              )}
            </p>

            <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
              {plans.map((plan) => {
                if (!isPlanId(plan.id)) return null
                const { priceMonth, priceYearMonthly } = PLAN_PRICES[plan.id]
                const showDiscount = period === "year"
                const currentPrice = showDiscount ? priceYearMonthly : priceMonth
                const discountPercent = Math.max(0, Math.round((1 - priceYearMonthly / priceMonth) * 100))
                const yearTotal = calculateTotalAmount(plan.id, "year", 1)

                return (
                  <Card
                    key={plan.id}
                    className={`py-5 px-4 sm:px-5 flex flex-col gap-0 transition-all duration-300 ${
                      plan.popular
                        ? "border-primary/50 bg-gradient-to-b from-primary/5 to-transparent dark:from-primary/10 dark:to-transparent relative overflow-hidden"
                        : "bg-card border-border hover:border-primary"
                    }`}
                  >
                    <CardHeader className="text-left pb-4 px-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <CardTitle className="text-2xl font-bold">{plan.title}</CardTitle>
                        {plan.popular && (
                          <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-primary/20 text-foreground">
                            {t.pricing.popularBadge}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground mt-1">{plan.subtitle}</p>
                    </CardHeader>
                    <CardContent className="flex-1 flex flex-col px-0">
                      <div className="flex items-baseline gap-2 mb-1 flex-wrap">
                        {showDiscount && discountPercent > 0 && (
                          <span className="text-sm font-medium text-green-400">
                            -{discountPercent}%
                          </span>
                        )}
                        {showDiscount && (
                          <span className="text-muted-foreground line-through text-lg">
                            {priceMonth}
                          </span>
                        )}
                        <span className="text-3xl font-bold">{currentPrice}</span>
                        <span className="text-muted-foreground text-sm">{t.pricing.perMonth}</span>
                      </div>
                      <p className="mb-6 min-h-[1.25rem] text-xs text-muted-foreground">
                        {period === "year"
                          ? formatPriceFromOrder(t.pricing.yearTotal, yearTotal, locale)
                          : t.pricing.monthNote}
                      </p>

                      <div className="space-y-3 mb-6 flex-1">
                        <div className="flex items-start gap-3 p-2 rounded-lg bg-background/50 border border-border">
                          <Disc3 className="h-5 w-5 text-primary mt-0.5 flex-shrink-0" />
                          <div>
                            <h3 className="font-semibold text-sm">{plan.releasesLimit}</h3>
                          </div>
                        </div>
                      </div>

                      <Button
                        size="lg"
                        variant={plan.popular ? "default" : "outline"}
                        className="w-full h-auto min-h-10 whitespace-normal px-3 py-2"
                        asChild
                      >
                        <Link
                          href={cabinetAuthHref(`/cabinet/subscription?buy=${plan.id}&period=${period}`, true)}
                          aria-label={`${t.pricing.ctaButton} · ${plan.title}`}
                          onClick={() => trackGoal("cta_pricing_click", { location: "pricing", plan: plan.id, period })}
                        >
                          {t.pricing.ctaButton}
                        </Link>
                      </Button>
                    </CardContent>
                  </Card>
                )
              })}
            </div>

            <p className="mx-auto mt-6 max-w-3xl text-center text-sm text-muted-foreground">
              {t.pricing.activeTrackNote}
            </p>

            <div className="mx-auto mt-10 flex max-w-3xl flex-col items-start justify-between gap-4 rounded-2xl border border-border bg-card/60 p-5 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <h3 className="text-base font-semibold">{t.pricing.fixStrip.title}</h3>
                <p className="text-sm text-muted-foreground">{formatPriceFromOrder(t.pricing.fixStrip.description, getFixPackUnitPriceRub(MAX_FIX_PACK_ORDER), locale)}</p>
              </div>
              <Button type="button" variant="outline" className="shrink-0" onClick={() => {
                setChoice("billing", "onetime")
                document.getElementById("pricing")?.scrollIntoView()
              }}>
                {t.pricing.fixStrip.cta}
              </Button>
            </div>
          </>
        )}

        <div className="mx-auto mt-12 max-w-4xl">
          <h3 className="mb-4 text-center text-lg font-semibold">{t.pricing.sharedTitle}</h3>
          <ul className="grid gap-3 text-sm sm:grid-cols-2">
            {(t.pricing.sharedItems as string[]).map((item) => (
              <li key={item} className="flex items-start gap-3 rounded-lg border border-border bg-background/50 p-3">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

export function Pricing({ asPageHeader = false }: { asPageHeader?: boolean }) {
  // На отдельной странице отдаём тарифы в первом HTML, не в скрытом сегменте Suspense.
  if (asPageHeader) return <PricingContent asPageHeader />
  return (
    <Suspense fallback={<section id="pricing" className="py-20" aria-hidden />}>
      <PricingContent asPageHeader={asPageHeader} />
    </Suspense>
  )
}
