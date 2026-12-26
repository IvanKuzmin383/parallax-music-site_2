"use client"

import { Suspense, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { useI18n } from "@/lib/i18n-context"
import {
  calculateFixPackTotalRub,
  cheaperFixPack,
  getFixPackUnitPriceRub,
  isValidFixPackTracksCount,
  MAX_FIX_PACK_ORDER,
} from "@/lib/fix-pack-pricing"
import { PaymentReturnStatus } from "@/components/payments/payment-return-status"
import { Disc3, ChevronLeft } from "lucide-react"
import { toast } from "sonner"

function PayFixPageContent() {
  const { t } = useI18n()
  const fix = t.payFix
  const searchParams = useSearchParams()

  const [tracksInput, setTracksInput] = useState(() => searchParams.get("tracks") ?? "5")

  useEffect(() => {
    setTracksInput(searchParams.get("tracks") ?? "5")
  }, [searchParams])
  const [email, setEmail] = useState("")
  const [telegram, setTelegram] = useState("")
  const [agreeOffer, setAgreeOffer] = useState(false)
  const [agreeTerms, setAgreeTerms] = useState(false)
  const [agreePersonalData, setAgreePersonalData] = useState(false)
  const [agreePrivacy, setAgreePrivacy] = useState(false)
  const [loading, setLoading] = useState(false)

  const tracksCount = /^\d+$/.test(tracksInput) ? Number(tracksInput) : NaN
  const validCount = isValidFixPackTracksCount(tracksCount)
  const unitPrice = validCount ? getFixPackUnitPriceRub(tracksCount) : 0
  const totalAmount = validCount ? calculateFixPackTotalRub(tracksCount) : 0
  const betterPack = cheaperFixPack(tracksCount)

  const canSubmit =
    validCount &&
    !!email.trim() &&
    agreeOffer &&
    agreeTerms &&
    agreePersonalData &&
    agreePrivacy &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return
    if (!canSubmit) {
      toast.error(t.pay.validationAgree)
      return
    }
    setLoading(true)
    try {
      const res = await fetch("/api/payments/fix/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tracksCount,
          email: email.trim(),
          telegram: telegram.trim(),
          consentPublicOffer: true,
          consentTermsOfUse: true,
          consentPersonalData: true,
          consentPrivacyPolicy: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.confirmationUrl) {
        window.location.href = data.confirmationUrl
        return
      }
      toast.error(data.error || t.pay.errorCreate)
    } catch (err) {
      console.error("pay/fix submit error", err)
      toast.error(t.pay.errorCreate)
    } finally {
      setLoading(false)
    }
  }

  // Возврат из банка: статус заказа подтверждаем на сервере, а не по параметру URL.
  const returnPaymentParam = searchParams.get("payment")
  const returnOrderId = searchParams.get("orderId")
  if (returnPaymentParam && returnOrderId) {
    return (
      <main className="min-h-screen bg-background pt-20">
        <div className="container mx-auto px-4 py-5">
          <div className="mx-auto max-w-xl space-y-4">
            <PaymentReturnStatus
              orderId={returnOrderId}
              hint={returnPaymentParam === "fail" ? "fail" : "return"}
              guest
            />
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
            href="/pricing?billing=onetime#pricing"
            className="inline-flex min-h-8 scroll-mt-24 items-center gap-2 text-sm text-foreground hover:underline"
          >
            <ChevronLeft className="h-4 w-4" />
            {fix.backToPricing}
          </Link>

          <div className="text-center">
            <h1 className="text-2xl font-bold mb-2">{fix.title}</h1>
            <p className="text-sm text-muted-foreground">{fix.description}</p>
          </div>

          <Card className="gap-3 py-4">
            <CardHeader>
              <CardTitle>{fix.planInfo}</CardTitle>
              <CardDescription>{fix.planSubtitle}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {t.pricing.fixTiers.map((tier) => (
                <div key={tier.id} className="flex items-start gap-2">
                  <Disc3 className="h-4 w-4 shrink-0 text-primary mt-0.5" aria-hidden />
                  <span>{tier.title} · {getFixPackUnitPriceRub(tier.defaultTracks)} {t.pricing.perTrack}</span>
                </div>
              ))}
              <p className="text-muted-foreground text-xs pt-1">{fix.royaltyNote}</p>
            </CardContent>
          </Card>

          <form onSubmit={handleSubmit} className="space-y-4 [&_:is(input,button,select)]:scroll-mt-24 [&_:is(input,button,select)]:scroll-mb-48">
            <Card className="gap-3 py-4">
              <CardHeader>
                <CardTitle><label htmlFor="fix-tracks">{fix.tracksCountLabel}</label></CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Input
                  id="fix-tracks"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_FIX_PACK_ORDER}
                  step={1}
                  required
                  value={tracksInput}
                  aria-invalid={!validCount}
                  aria-describedby="track-count-hint"
                  onChange={(e) => setTracksInput(e.target.value)}
                  disabled={loading}
                />
                <p id="track-count-hint" aria-live="polite" className={validCount ? "text-sm text-muted-foreground" : "text-sm text-rose-300"}>
                  {(validCount ? fix.tracksCountHint : fix.invalidTracksCount).replace("{max}", String(MAX_FIX_PACK_ORDER))}
                </p>
                {validCount && (
                  <p aria-live="polite" className="text-sm text-muted-foreground">
                    {unitPrice} ₽ × {tracksCount} ={" "}
                    <span className="font-semibold text-foreground">{totalAmount} ₽</span>
                  </p>
                )}
                {betterPack && (
                  <button
                    type="button"
                    className="rounded-lg bg-muted px-3 py-2 text-left text-sm hover:bg-muted/70"
                    onClick={() => setTracksInput(String(betterPack.count))}
                    disabled={loading}
                  >
                    {fix.betterPack.replace("{count}", String(betterPack.count)).replace("{amount}", String(betterPack.total))}
                  </button>
                )}
              </CardContent>
            </Card>

            <Card className="gap-3 py-4">
              <CardHeader>
                <CardTitle>{t.pay.yourData}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label htmlFor="fix-pay-email" className="block text-sm font-medium mb-1">
                    {t.pay.email} *
                  </label>
                  <Input
                    id="fix-pay-email"
                    type="email"
                    placeholder={t.pay.emailPlaceholder}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="fix-pay-telegram" className="block text-sm font-medium mb-1">
                    {t.pay.telegram}
                  </label>
                  <Input
                    id="fix-pay-telegram"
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
                    id="fix-agree-offer"
                    checked={agreeOffer}
                    onCheckedChange={(checked) => setAgreeOffer(Boolean(checked))}
                    disabled={loading}
                  />
                  <label htmlFor="fix-agree-offer" className="text-sm leading-snug cursor-pointer">
                    {t.pay.agreeOffer}{" "}
                    <Link href="/offer" target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-4 hover:text-rose-300">
                      {t.pay.offerLink}
                    </Link>
                  </label>
                </div>
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="fix-agree-terms"
                    checked={agreeTerms}
                    onCheckedChange={(checked) => setAgreeTerms(Boolean(checked))}
                    disabled={loading}
                  />
                  <label htmlFor="fix-agree-terms" className="text-sm leading-snug cursor-pointer">
                    {t.pay.agreeTerms}{" "}
                    <Link href="/terms" target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-4 hover:text-rose-300">
                      {t.pay.termsLink}
                    </Link>
                  </label>
                </div>
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="fix-agree-personal-data"
                    checked={agreePersonalData}
                    onCheckedChange={(checked) => setAgreePersonalData(Boolean(checked))}
                    disabled={loading}
                  />
                  <label htmlFor="fix-agree-personal-data" className="text-sm leading-snug cursor-pointer">
                    {t.pay.agreePersonalData}{" "}
                    <Link
                      href="/personal-data-consent"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-foreground underline underline-offset-4 hover:text-rose-300"
                    >
                      {t.pay.personalDataConsentLink}
                    </Link>
                  </label>
                </div>
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="fix-agree-privacy"
                    checked={agreePrivacy}
                    onCheckedChange={(checked) => setAgreePrivacy(Boolean(checked))}
                    disabled={loading}
                  />
                  <label htmlFor="fix-agree-privacy" className="text-sm leading-snug cursor-pointer">
                    {t.pay.agreePrivacy}{" "}
                    <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-4 hover:text-rose-300">
                      {t.pay.privacyPolicyLink}
                    </Link>
                  </label>
                </div>
              </CardContent>
            </Card>

            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between rounded-lg border p-4">
                <span className="font-medium">{t.pay.total}</span>
                <span className="text-2xl font-bold">{validCount ? totalAmount + " ₽" : "-"}</span>
              </div>
              <Button type="submit" size="lg" className="w-full" disabled={!canSubmit || loading}>
                {loading ? t.pay.loading : t.pay.payButton}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </main>
  )
}

export default function PayFixPage() {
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
      <PayFixPageContent />
    </Suspense>
  )
}
