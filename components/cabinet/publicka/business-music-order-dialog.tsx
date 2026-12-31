"use client"

import { walletRequest } from "@/lib/cabinet/wallet-request"
import { useServicePrices } from "@/lib/cabinet/hooks/use-service-prices"
import { useCallback, useMemo, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { BUSINESS_MUSIC_PRICE_RUB } from "@/lib/business-music-pricing"
import { useCabinetReleases } from "@/lib/cabinet/hooks/use-cabinet-releases"
import { BusinessMusicContentCheckbox } from "@/components/cabinet/publicka/business-music-content-checkbox"
import { BusinessMusicAlbumTrack } from "@/components/cabinet/publicka/business-music-album-track"
import {
  CabinetApplyCouponControl,
  couponPaymentPayload,
  type ApplicableCouponPreview,
} from "@/components/cabinet/shared/cabinet-apply-coupon"


type BusinessMusicOrderDialogProps = {
  triggerVariant?: "default" | "outline"
  triggerClassName?: string
  triggerLabel?: string
  onPaidFromBalance?: () => void
}

export function BusinessMusicOrderDialog({
  triggerVariant = "default",
  triggerClassName,
  triggerLabel = "Разместить",
  onPaidFromBalance,
}: BusinessMusicOrderDialogProps) {
  const [open, setOpen] = useState(false)
  const [releaseId, setReleaseId] = useState("")
  const [trackId, setTrackId] = useState("")
  const [comment, setComment] = useState("")
  const [contentConfirmed, setContentConfirmed] = useState(false)
  const [submitting, setSubmitting] = useState<"card" | "balance" | null>(null)
  const { byKey } = useServicePrices()
  const servicePriceRub = byKey("business_music")?.priceRub ?? BUSINESS_MUSIC_PRICE_RUB
  const [applyCoupon, setApplyCoupon] = useState(false)
  const [couponPreview, setCouponPreview] = useState<ApplicableCouponPreview | null>(null)
  const onCouponAppliedChange = useCallback(
    (next: boolean, preview: ApplicableCouponPreview | null) => {
      setApplyCoupon(next)
      setCouponPreview(preview)
    },
    []
  )
  const { releases, loading: releasesLoading } = useCabinetReleases("index")
  const dueRub =
    applyCoupon && couponPreview ? couponPreview.finalAmountRub : servicePriceRub

  const selectableReleases = useMemo(
    () => releases.filter((r) => r.kind !== "draft"),
    [releases]
  )

  const selectedRelease = useMemo(
    () => selectableReleases.find((r) => r.id === releaseId) ?? null,
    [selectableReleases, releaseId]
  )

  const resetForm = () => {
    setReleaseId("")
    setTrackId("")
    setComment("")
    setContentConfirmed(false)
  }

  const handlePay = async () => {
    if (submitting) return
    if (!selectedRelease) {
      toast.error("Выберите релиз из загруженных в кабинете")
      return
    }
    if (selectedRelease.kind === "album" && !trackId) return
    if (!contentConfirmed) {
      toast.error("Подтвердите права на размещение и отсутствие ненормативной лексики")
      return
    }

    setSubmitting("balance")
    try {
      const res = await walletRequest("/api/cabinet/payments/business-music/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          releaseId: selectedRelease.id,
          trackId: trackId || undefined,
          comment: comment.trim(),
          contentConfirmed,
          returnPath: "/cabinet/publicka",
          payFromBalance: true,
          ...couponPaymentPayload(applyCoupon, couponPreview, servicePriceRub),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Не удалось оплатить с баланса")
        return
      }
      if (data.paid === true) {
        toast.success("Оплата с баланса прошла успешно. Заказ принят в работу.")
        resetForm()
        setOpen(false)
        onPaidFromBalance?.()
        return
      }
      toast.error("Не удалось оплатить с баланса")
    } catch {
      toast.error("Ошибка при оплате с баланса")
    } finally {
      setSubmitting(null)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setContentConfirmed(false)
      }}
    >
      <DialogTrigger asChild>
        <Button variant={triggerVariant} className={cn("shadow-none hover:shadow-none", triggerClassName)}>
          <Send className="h-4 w-4 mr-2" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Размещение в "Музыка для бизнеса"</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="publicka-release">Релиз из кабинета</Label>
            <Select
              value={releaseId || undefined}
              onValueChange={(value) => {
                setReleaseId(value)
                setTrackId("")
                setContentConfirmed(false)
              }}
              disabled={Boolean(submitting) || releasesLoading}
            >
              <SelectTrigger id="publicka-release" className="w-full">
                <SelectValue
                  placeholder={
                    releasesLoading ? "Загрузка релизов..." : "Выберите релиз"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {selectableReleases.map((release) => (
                  <SelectItem key={release.id} value={release.id}>
                    {release.artist ? `${release.artist} - ${release.title}` : release.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!releasesLoading && selectableReleases.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Нет загруженных релизов.{" "}
                <Link
                  href="/cabinet/upload"
                  className="text-primary underline-offset-2 hover:underline"
                >
                  Загрузить релиз
                </Link>
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Для связи используем почту и Telegram из профиля.
              </p>
            )}
          </div>
          {selectedRelease?.kind === "album" ? (
            <BusinessMusicAlbumTrack
              key={releaseId} releaseId={releaseId} value={trackId} disabled={Boolean(submitting)}
              onChange={id => { setTrackId(id); setContentConfirmed(false) }}
            />
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="publicka-comment">Комментарий (необязательно)</Label>
            <Textarea
              id="publicka-comment"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Пожелания к заказу"
              rows={3}
            />
          </div>
          <CabinetApplyCouponControl
            orderType="business_music"
            amountRub={servicePriceRub}
            applied={applyCoupon}
            onAppliedChange={onCouponAppliedChange}
            compact
          />
          <p className="font-semibold">
            Итого: {dueRub.toLocaleString("ru-RU")} ₽ / трек
            {!applyCoupon ? ` (${servicePriceRub.toLocaleString("ru-RU")} ₽ / трек)` : null}
          </p>
          <BusinessMusicContentCheckbox
            checked={contentConfirmed}
            onCheckedChange={setContentConfirmed}
            disabled={Boolean(submitting) || !selectedRelease || (selectedRelease.kind === "album" && !trackId)}
          />
          <Button
            onClick={() => void handlePay()}
            disabled={Boolean(submitting) || !selectedRelease || !contentConfirmed}
            className="w-full"
          >
            {submitting === "balance"
              ? "Оплата..."
              : dueRub <= 0
                ? "Оформить бесплатно"
                : "Оплатить с баланса"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
