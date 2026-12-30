"use client"

import { useEffect, useState } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import Link from "next/link"
import {
  FIX_PACK_PRICE_TIER_1_RUB,
  FIX_PACK_PRICE_TIER_2_RUB,
  FIX_PACK_PRICE_TIER_3_RUB,
  getTrackPurchaseQuote,
  MAX_FIX_PACK_ORDER,
} from "@/lib/fix-pack-pricing"
import { TRACK_PRICE_RUB, MAX_TRACKS_TOPUP } from "@/lib/track-pricing"
import { useI18n } from "@/lib/i18n-context"
import { useCabinetSession } from "@/lib/cabinet/hooks/use-cabinet-session"
import { walletRequest } from "@/lib/cabinet/wallet-request"
import { trackGoal } from "@/lib/analytics"
import { toast } from "sonner"

const TRACKS_MIN = 1

type PurchaseTracksDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCloseAutoFocus?: (event: Event) => void
  /** Ступенчатый прайс Fix (500/400/350); иначе flat legacy 300/400 */
  useFixPackPricing?: boolean
  unitPriceRub?: number
  title?: string
  description?: string
  /** Вызывается после подтверждённой оплаты с баланса (оплата картой подтверждается на возврате из банка). */
  onPaid?: () => void
  /** Предзаполненное количество треков (например, с публичной страницы тарифов). */
  initialTracks?: string | number
}

export function PurchaseTracksDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  useFixPackPricing = false,
  unitPriceRub,
  title = "Лимит треков исчерпан",
  description,
  onPaid,
  initialTracks,
}: PurchaseTracksDialogProps) {
  const { t } = useI18n()
  const { user, refresh: refreshSession } = useCabinetSession()
  const walletBalance = user?.walletBalance ?? 0
  /** Fix: баланс или карта. Дозаказ треков по старому тарифу: только баланс. */
  const [chosenMethod, setChosenMethod] = useState<"wallet" | "card" | null>(null)
  const [tracksInput, setTracksInput] = useState(() => String(initialTracks ?? 5))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [consentOfferLicense, setConsentOfferLicense] = useState(false)

  const maxTracks = useFixPackPricing ? MAX_FIX_PACK_ORDER : MAX_TRACKS_TOPUP
  const legacyPrice = unitPriceRub ?? TRACK_PRICE_RUB
  const quote = getTrackPurchaseQuote(tracksInput, useFixPackPricing ? undefined : legacyPrice)
  const walletEnough = !!quote && walletBalance >= quote.total
  const payMethod: "wallet" | "card" = !useFixPackPricing
    ? "wallet"
    : chosenMethod === "wallet" && walletEnough
      ? "wallet"
      : chosenMethod === "card"
        ? "card"
        : walletEnough
          ? "wallet"
          : "card"
  const resolvedDescription =
    description ??
    (useFixPackPricing
      ? `Цена за трек при покупке 1-5 треков - ${FIX_PACK_PRICE_TIER_1_RUB}\u00a0₽, 6-10 треков - ${FIX_PACK_PRICE_TIER_2_RUB}\u00a0₽, от 11 треков - ${FIX_PACK_PRICE_TIER_3_RUB}\u00a0₽.`
      : `Чтобы загрузить больше треков, оплатите дополнительные. Цена за один трек - ${legacyPrice} ₽.`)

  useEffect(() => {
    if (open && initialTracks !== undefined) setTracksInput(String(initialTracks))
  }, [open, initialTracks])

  useEffect(() => {
    if (!open) {
      setConsentOfferLicense(false)
      setError(null)
      setChosenMethod(null)
    }
  }, [open])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!quote || loading) return
    const { tracksCount, total } = quote
    if (!consentOfferLicense) {
      setError(t.pay.validationConsentOfferLicense)
      return
    }
    setError(null)
    setLoading(true)
    try {
      const endpoint = useFixPackPricing
        ? "/api/cabinet/payments/fix-pack/create"
        : "/api/cabinet/payments/tracks/create"
      const request = payMethod === "wallet" ? walletRequest : fetch
      const res = await request(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          tracksCount,
          consentOfferLicense: true,
          ...(useFixPackPricing ? { payMethod } : {}),
          ...(payMethod === "wallet" ? { expectedAmountRub: total } : {}),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        confirmationUrl?: string
        paid?: boolean
        error?: string
      }
      if (!res.ok) {
        setError(data.error || "Не удалось создать платёж")
        return
      }
      if (data.confirmationUrl) {
        trackGoal("plan_checkout_start", { order_type: useFixPackPricing ? "fix_pack" : "tracks", method: "card" })
        window.location.href = data.confirmationUrl
        return
      }
      if (data.paid) {
        // Оплата с баланса: сервер уже списал деньги и начислил треки.
        toast.success(`Оплачено с баланса: ${total.toLocaleString("ru-RU")} ₽. Треки добавлены.`)
        trackGoal("purchase_success", { order_type: useFixPackPricing ? "fix_pack" : "tracks", method: "wallet" })
        await refreshSession({ silent: true })
        onPaid?.()
        onOpenChange(false)
        return
      }
      setError("Неверный ответ сервера")
    } catch {
      setError("Ошибка сети, попробуйте позже")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90dvh] grid-cols-1 overflow-y-auto px-4 [overflow-wrap:anywhere] sm:max-w-md sm:px-6"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{resolvedDescription}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="tracksCount">{t.payFix.tracksCountLabel}</Label>
            <Input
              id="tracksCount"
              type="number"
              inputMode="numeric"
              min={TRACKS_MIN}
              max={maxTracks}
              step={1}
              required
              value={tracksInput}
              aria-invalid={!quote}
              aria-describedby="purchase-tracks-hint"
              onChange={(e) => setTracksInput(e.target.value)}
              disabled={loading}
            />
            <p
              id="purchase-tracks-hint"
              aria-live="polite"
              className={quote ? "text-sm text-muted-foreground" : "text-sm text-destructive"}
            >
              {(quote ? t.payFix.tracksCountHint : t.payFix.invalidTracksCount).replace("{max}", String(maxTracks))}
            </p>
          </div>
          {quote && (
            <p className="text-sm font-medium" aria-live="polite">
              {quote.unitPrice} ₽ × {quote.tracksCount} = {quote.total} ₽
            </p>
          )}
          <div className="flex flex-row items-start gap-3 rounded-md border border-border p-4">
            <Checkbox
              id="purchase-consent-offer-license"
              checked={consentOfferLicense}
              onCheckedChange={(checked) => setConsentOfferLicense(checked === true)}
              disabled={loading}
            />
            <label
              htmlFor="purchase-consent-offer-license"
              className="text-sm font-normal leading-snug cursor-pointer"
            >
              {t.pay.consentOfferLicenseIntro}{" "}
              <Link href="/offer" className="text-primary hover:underline" target="_blank" rel="noopener noreferrer">
                {t.pay.offerLink}
              </Link>{" "}
              *
            </label>
          </div>
          {useFixPackPricing ? (
            <fieldset className="space-y-2" disabled={loading || !quote}>
              <legend className="text-sm font-medium">Способ оплаты</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <label
                  className={`flex cursor-pointer flex-col gap-0.5 rounded-md border p-3 text-sm ${
                    payMethod === "card" ? "border-primary bg-primary/5" : "border-border"
                  }`}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <input
                      type="radio"
                      name="fix-pay-method"
                      checked={payMethod === "card"}
                      onChange={() => setChosenMethod("card")}
                    />
                    Банковская карта
                  </span>
                  <span className="text-xs text-muted-foreground">Оплата на странице ТБанка</span>
                </label>
                <label
                  className={`flex flex-col gap-0.5 rounded-md border p-3 text-sm ${
                    walletEnough ? "cursor-pointer" : "cursor-not-allowed opacity-60"
                  } ${payMethod === "wallet" ? "border-primary bg-primary/5" : "border-border"}`}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <input
                      type="radio"
                      name="fix-pay-method"
                      checked={payMethod === "wallet"}
                      disabled={!walletEnough}
                      onChange={() => setChosenMethod("wallet")}
                    />
                    С баланса кабинета
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {!quote || walletEnough
                      ? `Доступно ${walletBalance.toLocaleString("ru-RU")} ₽`
                      : `Не хватает: на балансе ${walletBalance.toLocaleString("ru-RU")} ₽`}
                  </span>
                </label>
              </div>
            </fieldset>
          ) : null}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              className="h-auto min-h-9 whitespace-normal"
              disabled={!quote || loading || !consentOfferLicense}
            >
              {loading
                ? "Создание платежа…"
                : !quote
                  ? t.pay.payButton
                  : payMethod === "card"
                    ? `Оплатить картой ${quote.total.toLocaleString("ru-RU")} ₽`
                    : `Оплатить с баланса ${quote.total.toLocaleString("ru-RU")} ₽`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
