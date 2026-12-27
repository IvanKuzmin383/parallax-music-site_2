"use client"

import { Suspense, useState, useEffect } from "react"
import { useParams, useSearchParams } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { PriceChoice } from "@/components/payments/price-choice"
import { useI18n } from "@/lib/i18n-context"
import { formatMonthsCountLabel, formatPayPeriodOptionLabel } from "@/lib/pay-period-labels"
import { calculateTotalAmount, getMaxPeriods, isPlanId } from "@/lib/plan-pricing"
import { PaymentReturnStatus } from "@/components/payments/payment-return-status"
import { readPaymentReturn } from "@/lib/payment-return"
import { Spinner } from "@/components/ui/spinner"
import { Disc3, ChevronLeft } from "lucide-react"
import { toast } from "sonner"

type Period = "month" | "year"

function PayPageContent() {
  const params = useParams<{ planId: string }>()
  const searchParams = useSearchParams()
  const { t, locale } = useI18n()

  const initialPeriod = (searchParams.get("period") as Period) === "month" ? "month" : "year"
  const fromCabinet =
    searchParams.get("from") === "cabinet" ||
    (searchParams.get("return") || "").startsWith("/cabinet")
  const returnPathParam = (searchParams.get("return") || "").trim()
  const returnPath =
    returnPathParam.startsWith("/cabinet") && !returnPathParam.includes("..")
      ? returnPathParam
      : fromCabinet
        ? "/cabinet/subscription"
        : null

  const [period, setPeriod] = useState<Period>(initialPeriod)
  const [periodsCount, setPeriodsCount] = useState(1)
  const [email, setEmail] = useState("")
  const [emailLocked, setEmailLocked] = useState(false)
  const [telegram, setTelegram] = useState("")
  const [agreeOffer, setAgreeOffer] = useState(false)
  const [agreeTerms, setAgreeTerms] = useState(false)
  const [agreePersonalData, setAgreePersonalData] = useState(false)
  const [agreePrivacy, setAgreePrivacy] = useState(false)
  const [enableAutopay, setEnableAutopay] = useState(false)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    // После оплаты с кабинета банк может вернуть на /pay/... - уводим на хаб
    const paymentReturn = readPaymentReturn(searchParams)
    if (paymentReturn && (fromCabinet || returnPath)) {
      const q = new URLSearchParams()
      q.set("payment", searchParams.get("payment") === "fail" ? "fail" : "return")
      if (paymentReturn.orderId) q.set("orderId", paymentReturn.orderId)
      window.location.replace(`/cabinet/subscription?${q.toString()}`)
      return
    }

    let cancelled = false
    void (async () => {
      try {
        const res = await fetch("/api/cabinet/user", { credentials: "include" })
        if (!res.ok || cancelled) return
        const data = (await res.json()) as {
          user?: { email?: string; telegram?: string | null }
        }
        const sessionEmail = data.user?.email?.trim()
        if (sessionEmail) {
          setEmail(sessionEmail)
          setEmailLocked(true)
        }
        const tg = data.user?.telegram?.trim()
        if (tg) setTelegram(tg)
      } catch {
        // гость - форма как раньше
      }
    })()
    return () => {
      cancelled = true
    }
  }, [fromCabinet, returnPath, searchParams])

  const planId = params.planId
  const plan = isPlanId(planId) ? t.pricing.plans.find((p) => p.id === planId) : null
  const maxPeriods = getMaxPeriods(period)
  const totalMonths = periodsCount * (period === "month" ? 1 : 12)
  const totalAmount = isPlanId(planId) ? calculateTotalAmount(planId, period, periodsCount) : 0
  const pricePerMonth = totalAmount / totalMonths
  const backHref = fromCabinet || emailLocked
    ? "/cabinet/subscription"
    : `/pricing?billing=subscription&period=${period}#pricing`

  const canSubmit =
    !!plan &&
    !!email.trim() &&
    agreeOffer &&
    agreeTerms &&
    agreePersonalData &&
    agreePrivacy &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!plan || loading) return
    if (!canSubmit) {
      toast.error(t.pay.validationAgree)
      return
    }
    setLoading(true)
    try {
      const res = await fetch("/api/payments/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          planId: plan.id,
          period,
          periodsCount,
          email: email.trim(),
          telegram: telegram.trim(),
          consentPublicOffer: true,
          consentTermsOfUse: true,
          consentPersonalData: true,
          consentPrivacyPolicy: true,
          enableRecurrent: enableAutopay,
          fromCabinet: Boolean(fromCabinet || emailLocked),
          returnPath: returnPath || undefined,
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (res.ok && data.confirmationUrl) {
        window.location.href = data.confirmationUrl
        return
      }
      toast.error(data.error || t.pay.errorCreate)
    } catch (err) {
      console.error("pay/submit error", err)
      toast.error(t.pay.errorCreate)
    } finally {
      setLoading(false)
    }
  }

  // Возврат из банка (гость): статус заказа подтверждаем на сервере, а не по параметру URL.
  const paymentReturn = readPaymentReturn(searchParams)
  if (paymentReturn && (fromCabinet || returnPath)) {
    return <Spinner className="mx-auto my-20 h-8 w-8" />
  }
  if (paymentReturn) {
    return (
      <main className="min-h-screen bg-background pt-20">
        <div className="container mx-auto px-4 py-5">
          <div className="mx-auto max-w-xl space-y-4">
            <PaymentReturnStatus
              orderId={paymentReturn.orderId}
              guest={!emailLocked}
              continueHref="/cabinet/subscription"
              continueLabel={t.pay.backToCabinet}
            />
          </div>
        </div>
      </main>
    )
  }

  if (!plan) {
    return (
      <main className="min-h-screen bg-background pt-20">
        <div className="container mx-auto px-4 py-5">
          <div className="max-w-xl mx-auto text-center space-y-4">
            <h1 className="text-2xl font-bold">{t.pay.planNotFound}</h1>
            <Button variant="outline" asChild>
              <Link href={backHref}>{fromCabinet || emailLocked ? t.pay.backToCabinet : t.pay.backToPricing}</Link>
            </Button>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-background pt-20">
      <div className="container mx-auto px-4 py-5">
        <div className="max-w-xl mx-auto space-y-4">
          <Link
            href={backHref}
            className="inline-flex min-h-8 scroll-mt-24 items-center gap-2 text-sm text-foreground hover:underline"
          >
            <ChevronLeft className="h-4 w-4" />
            {fromCabinet || emailLocked ? t.pay.backToCabinet : t.pay.backToPricing}
          </Link>

          <div className="text-center">
            <h1 className="text-2xl font-bold mb-2">{t.pay.title}</h1>
            <p className="text-sm text-muted-foreground">{t.pay.description}</p>
          </div>

          <Card className="gap-3 py-4">
            <CardHeader>
              <CardTitle>{t.pay.planInfo}</CardTitle>
              <CardDescription>
                {plan.title} - {plan.subtitle}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3">
                <Disc3 className="h-5 w-5 text-primary mt-0.5" />
                <span className="text-sm font-medium">{plan.releasesLimit}</span>
              </div>
            </CardContent>
          </Card>

          <form onSubmit={handleSubmit} className="space-y-4 [&_:is(input,button,select)]:scroll-mt-24 [&_:is(input,button,select)]:scroll-mb-48">
            <Card className="gap-3 py-4">
              <CardHeader>
                <CardTitle>{t.pay.period}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <PriceChoice<Period>
                  legend={t.pay.period}
                  value={period}
                  options={[
                    { value: "month", label: t.pay.periodMonth },
                    { value: "year", label: t.pay.periodYear },
                  ]}
                  onChange={(nextPeriod) => {
                    setPeriod(nextPeriod)
                    setPeriodsCount(1)
                  }}
                  disabled={loading}
                />

                <div>
                  <label htmlFor="pay-periods" className="block text-sm font-medium mb-1">
                    {t.pay.periodsCount}
                  </label>
                  <select
                    id="pay-periods"
                    className="w-full h-9 rounded-md border border-input bg-white text-black dark:bg-background dark:text-foreground px-3 text-sm"
                    value={periodsCount}
                    onChange={(e) => setPeriodsCount(parseInt(e.target.value, 10))}
                    disabled={loading}
                  >
                    {Array.from({ length: maxPeriods }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {formatPayPeriodOptionLabel(n, period, locale)}
                      </option>
                    ))}
                  </select>
                </div>
                <p aria-live="polite" className="text-sm text-muted-foreground">
                  {pricePerMonth} {t.pricing.perMonth} × {formatMonthsCountLabel(totalMonths, locale)} ={" "}
                  <span className="font-semibold text-foreground">{totalAmount} ₽</span>
                </p>
              </CardContent>
            </Card>

            <Card className="gap-3 py-4">
              <CardHeader>
                <CardTitle>{t.pay.yourData}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label htmlFor="pay-email" className="block text-sm font-medium mb-1">
                    {t.pay.email} *
                  </label>
                  <Input
                    id="pay-email"
                    type="email"
                    placeholder={t.pay.emailPlaceholder}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading || emailLocked}
                    required
                  />
                  {emailLocked ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t.pay.lockedEmail}
                    </p>
                  ) : null}
                </div>
                <div>
                  <label htmlFor="pay-telegram" className="block text-sm font-medium mb-1">
                    {t.pay.telegram}
                  </label>
                  <Input
                    id="pay-telegram"
                    type="text"
                    placeholder={t.pay.telegramPlaceholder}
                    value={telegram}
                    onChange={(e) => setTelegram(e.target.value)}
                    disabled={loading}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6 space-y-4">
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="agree-offer"
                    checked={agreeOffer}
                    onCheckedChange={(checked) => setAgreeOffer(Boolean(checked))}
                    disabled={loading}
                  />
                  <label
                    htmlFor="agree-offer"
                    className="text-sm leading-snug cursor-pointer"
                  >
                    {t.pay.agreeOffer}{" "}
                    <Link
                      href="/offer"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-foreground underline underline-offset-4 hover:text-rose-300"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {t.pay.offerLink}
                    </Link>
                  </label>
                </div>
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="agree-terms"
                    checked={agreeTerms}
                    onCheckedChange={(checked) => setAgreeTerms(Boolean(checked))}
                    disabled={loading}
                  />
                  <label
                    htmlFor="agree-terms"
                    className="text-sm leading-snug cursor-pointer"
                  >
                    {t.pay.agreeTerms}{" "}
                    <Link
                      href="/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-foreground underline underline-offset-4 hover:text-rose-300"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {t.pay.termsLink}
                    </Link>
                  </label>
                </div>
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="agree-personal-data"
                    checked={agreePersonalData}
                    onCheckedChange={(checked) => setAgreePersonalData(Boolean(checked))}
                    disabled={loading}
                  />
                  <label
                    htmlFor="agree-personal-data"
                    className="text-sm leading-snug cursor-pointer"
                  >
                    {t.pay.agreePersonalData}{" "}
                    <Link
                      href="/personal-data-consent"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-foreground underline underline-offset-4 hover:text-rose-300"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {t.pay.personalDataConsentLink}
                    </Link>
                  </label>
                </div>
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="agree-privacy"
                    checked={agreePrivacy}
                    onCheckedChange={(checked) => setAgreePrivacy(Boolean(checked))}
                    disabled={loading}
                  />
                  <label htmlFor="agree-privacy" className="text-sm leading-snug cursor-pointer">
                    {t.pay.agreePrivacy}{" "}
                    <Link
                      href="/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-foreground underline underline-offset-4 hover:text-rose-300"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {t.pay.privacyPolicyLink}
                    </Link>
                  </label>
                </div>
              </CardContent>
            </Card>

            <div className="flex flex-col gap-4">
              <div className="rounded-lg border p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="enable-autopay"
                    checked={enableAutopay}
                    onCheckedChange={(checked) => setEnableAutopay(checked === true)}
                    disabled={loading}
                  />
                  <label htmlFor="enable-autopay" className="text-sm font-medium leading-snug cursor-pointer">
                    {t.pay.enableAutopay}
                  </label>
                </div>
                <p className="text-xs text-muted-foreground pl-7">
                  {enableAutopay ? t.pay.enableAutopayHintOn : t.pay.enableAutopayHintOff}
                </p>
              </div>
              <div className="flex items-center justify-between rounded-lg border p-4">
                <span className="font-medium">{t.pay.total}</span>
                <span className="text-2xl font-bold">{totalAmount} ₽</span>
              </div>
              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={!canSubmit || loading}
              >
                {loading ? t.pay.loading : t.pay.payButton}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </main>
  )
}

export default function PayPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-background pt-20 flex items-center justify-center">
          <div className="space-y-3 px-5 text-center">
            <p className="text-muted-foreground">Загрузка формы оплаты</p>
            <noscript>
              <p>Для оформления заказа включите JavaScript в браузере.</p>
              <a className="underline" href="/pricing">К тарифам</a>
            </noscript>
          </div>
        </main>
      }
    >
      <PayPageContent />
    </Suspense>
  )
}

