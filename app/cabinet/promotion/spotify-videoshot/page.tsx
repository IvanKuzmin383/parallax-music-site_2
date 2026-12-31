"use client"

import { walletRequest } from "@/lib/cabinet/wallet-request"
import { useServicePrices } from "@/lib/cabinet/hooks/use-service-prices"
import { useCabinetTrackOptions } from "@/lib/cabinet/hooks/use-cabinet-releases"
import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { useI18n } from "@/lib/i18n-context"
import {
  getCabinetServiceHubBackLabel,
  getCabinetServiceHubHref,
} from "@/lib/cabinet/service-back"
import { SPOTIFY_VIDEOSHOT_PRICE_RUB } from "@/lib/spotify-videoshot-pricing"
import { ExampleVideoGallery } from "@/components/cabinet/shared/example-video-gallery"
import { toast } from "sonner"
import {
  CabinetApplyCouponControl,
  couponPaymentPayload,
  type ApplicableCouponPreview,
} from "@/components/cabinet/shared/cabinet-apply-coupon"

function SpotifyVideoshotPageInner() {
  const pathname = usePathname()
  const backHref = getCabinetServiceHubHref(pathname)
  const { t, locale } = useI18n()
  const backLabel = getCabinetServiceHubBackLabel(backHref, t.cabinet.promotion.backToServices)
  const service = t.cabinet.promotion.spotifyVideoshot
  const formText = t.cabinet.promotion.trackCover
  const [orderOpen, setOrderOpen] = useState(false)
  const { tracks, tracksLoading } = useCabinetTrackOptions()
  const [trackTitle, setTrackTitle] = useState("")
  const [orderWithoutTrackSelection, setOrderWithoutTrackSelection] = useState(false)
  const [comment, setComment] = useState("")
  const [contactType, setContactType] = useState<"telegram" | "vk" | "max">("telegram")
  const [contactValue, setContactValue] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { byKey } = useServicePrices()
  const servicePriceRub = byKey("spotify_videoshot")?.priceRub ?? SPOTIFY_VIDEOSHOT_PRICE_RUB
  const [applyCoupon, setApplyCoupon] = useState(false)
  const [couponPreview, setCouponPreview] = useState<ApplicableCouponPreview | null>(null)
  const onCouponAppliedChange = useCallback(
    (next: boolean, preview: ApplicableCouponPreview | null) => {
      setApplyCoupon(next)
      setCouponPreview(preview)
    },
    []
  )
  const initialTrackPickedRef = useRef(false)

  useEffect(() => {
    if (initialTrackPickedRef.current || !tracks.length) return
    initialTrackPickedRef.current = true
    setTrackTitle(tracks[0].trackName)
  }, [tracks])

  useEffect(() => {
    if (!orderOpen) setError(null)
  }, [orderOpen])

  const hasTracks = tracks.length > 0
  const validTrackTitle = orderWithoutTrackSelection || trackTitle.trim().length > 0
  const validComment = comment.trim().length >= 2
  const validContact = contactValue.trim().length >= 2

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validTrackTitle || !validContact || !validComment || (!orderWithoutTrackSelection && !hasTracks)) {
      if (!validTrackTitle) setError(formText.validationTrackTitle)
      else if (!orderWithoutTrackSelection && !hasTracks) setError(formText.validationNoTracks)
      else if (!validComment) setError(formText.validationComment)
      else if (!validContact) setError(formText.validationContact)
      return
    }
    setError(null)
    setLoading(true)
    try {
      const res = await walletRequest("/api/cabinet/payments/spotify-videoshot/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          trackTitle: orderWithoutTrackSelection ? "" : trackTitle.trim(),
          comment: comment.trim(),
          contactType,
          contactValue: contactValue.trim(),
          ...couponPaymentPayload(applyCoupon, couponPreview, servicePriceRub),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { paid?: boolean; error?: string }
      if (!res.ok) {
        setError(data.error || formText.errorCreate)
        return
      }
      if (data.paid) {
        toast.success("Оплата с баланса прошла успешно. Заказ принят в работу.")
        return
      }
      setError(formText.errorCreate)
    } catch {
      setError(formText.errorNetwork)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="w-full min-w-0 max-w-none space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href={backHref}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold">{service.title}</h1>
            <p className="text-muted-foreground">{service.description}</p>
          </div>
        </div>

        <Card className="w-full min-w-0 max-w-none">
        <CardHeader>
            <CardTitle className="text-xl">{service.serviceDescriptionTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <p className="text-muted-foreground">{service.serviceDescription}</p>
            {service.warningTitle && service.warningText ? (
              <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
                <p className="font-semibold text-destructive">{service.warningTitle}</p>
                <p className="mt-1 text-muted-foreground">{service.warningText}</p>
              </div>
            ) : null}
            {service.examples?.length ? (
              <div className="space-y-3">
                <p className="font-medium">{service.examplesTitle}</p>
                <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                  {service.examples.map((example) => (
                    <li key={example}>{example}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {service.exampleVideos?.length ? (
              <div className="space-y-3">
                <p className="font-medium">{service.videosTitle}</p>
                <ExampleVideoGallery videos={service.exampleVideos} retryLabel={locale === "en" ? "Retry" : "Повторить"} />
              </div>
            ) : null}
            <div>
              <h2 className="text-lg font-semibold mb-2">{service.priceTitle}</h2>
              <p className="text-primary text-xl font-bold">{service.price}</p>
            </div>
            <div className="flex justify-start">
              <Button type="button" onClick={() => setOrderOpen(true)}>
                {formText.orderButton}
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-2">
          <Button variant="outline" asChild>
            <Link href={backHref}>{backLabel}</Link>
          </Button>
        </div>
      <Dialog open={orderOpen} onOpenChange={setOrderOpen}>
        <DialogContent className="w-[95vw] sm:max-w-[84rem] max-h-[95vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{service.title}</DialogTitle>
            <DialogDescription>{formText.orderDialogDescription}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="spotify-videoshot-track-title">Трек для видеошота</Label>
              <div className="flex items-start gap-3 rounded-md border border-border p-3">
                <Checkbox
                  id="spotify-videoshot-without-track-selection"
                  checked={orderWithoutTrackSelection}
                  onCheckedChange={(checked) => setOrderWithoutTrackSelection(checked === true)}
                  disabled={loading}
                />
                <label htmlFor="spotify-videoshot-without-track-selection" className="text-sm font-normal leading-snug cursor-pointer">
                  {formText.orderWithoutTrackSelectionLabel}
                </label>
              </div>
              {orderWithoutTrackSelection ? (
                <p className="text-sm text-muted-foreground">{formText.orderWithoutTrackSelectionHint}</p>
              ) : null}
              <select
                id="spotify-videoshot-track-title"
                className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                value={trackTitle}
                onChange={(e) => setTrackTitle(e.target.value)}
                disabled={loading || tracksLoading || !hasTracks || orderWithoutTrackSelection}
              >
                {tracksLoading ? (
                  <option value="">{formText.trackSelectLoading}</option>
                ) : hasTracks ? (
                  tracks.map((track) => (
                    <option key={track.id} value={track.trackName}>
                      {track.trackName}
                    </option>
                  ))
                ) : (
                  <option value="">{formText.trackSelectEmpty}</option>
                )}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="spotify-videoshot-comment">{formText.commentLabel}</Label>
              <Textarea
                id="spotify-videoshot-comment"
                placeholder={formText.commentPlaceholder}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={4}
                disabled={loading}
              />
              <p className="text-sm text-muted-foreground">{formText.commentRequiredHint}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="spotify-videoshot-contact-type">{formText.contactTypeLabel}</Label>
              <select
                id="spotify-videoshot-contact-type"
                className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                value={contactType}
                onChange={(e) => setContactType(e.target.value as "telegram" | "vk" | "max")}
                disabled={loading}
              >
                <option value="telegram">{formText.contactTypeTelegram}</option>
                <option value="vk">{formText.contactTypeVk}</option>
                <option value="max">{formText.contactTypeMax}</option>
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="spotify-videoshot-contact-value">{formText.contactValueLabel}</Label>
              <Input
                id="spotify-videoshot-contact-value"
                type="text"
                placeholder={formText.contactValuePlaceholder}
                value={contactValue}
                onChange={(e) => setContactValue(e.target.value)}
                disabled={loading}
              />
            </div>

            <CabinetApplyCouponControl
              orderType="spotify_videoshot"
              amountRub={servicePriceRub}
              applied={applyCoupon}
              onAppliedChange={onCouponAppliedChange}
              compact
            />

            <p className="text-sm font-medium">
              {formText.totalLabel}:{" "}
              {applyCoupon && couponPreview
                ? couponPreview.finalAmountRub
                : servicePriceRub}{" "}
              {formText.currencySuffix}
            </p>

            {error && <p className="text-sm text-destructive">{error}</p>}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOrderOpen(false)} disabled={loading}>
                {formText.cancel}
              </Button>
              <Button
                type="submit"
                disabled={!validTrackTitle || !validContact || !validComment || (!orderWithoutTrackSelection && !hasTracks) || loading}
              >
                {loading ? formText.payLoading : formText.pay}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function SpotifyVideoshotPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background p-4" />}>
      <SpotifyVideoshotPageInner />
    </Suspense>
  )
}
