"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import type { CabinetUserView } from "@/lib/cabinet/types"
import { formatSubscriptionDay } from "@/lib/moscow-time"
import {
  calculateTotalAmount,
  getMaxPeriods,
  planIdToSubscriptionName,
  PLAN_PRICES,
  type PlanId,
} from "@/lib/plan-pricing"
import { formatMonthsCountLabel, formatPayPeriodOptionLabel } from "@/lib/pay-period-labels"

export type SubscriptionPurchaseIntent = "extra_slot"

export type CabinetSubscriptionCheckoutParams = {
  planId: PlanId
  slotId?: string
  purchaseIntent?: SubscriptionPurchaseIntent
  period?: "month" | "year"
}

type Props = {
  open: boolean
  planId: PlanId | null
  purchaseIntent?: SubscriptionPurchaseIntent
  initialPeriod?: "month" | "year"
  user: CabinetUserView | null
  initialSlotId?: string
  onOpenChange: (open: boolean) => void
  onCloseAutoFocus: (event: Event) => void
}

type Period = "month" | "year"

export function CabinetSubscriptionCheckoutDialog({
  open,
  planId,
  purchaseIntent,
  initialPeriod = "year",
  user,
  initialSlotId,
  onOpenChange,
  onCloseAutoFocus,
}: Props) {
  const [period, setPeriod] = useState<Period>(initialPeriod)
  const [selectedId, setSelectedId] = useState(initialSlotId)
  const [periodsCount, setPeriodsCount] = useState(1)
  const [agreeOffer, setAgreeOffer] = useState(false)
  const [agreeTerms, setAgreeTerms] = useState(false)
  const [agreePersonalData, setAgreePersonalData] = useState(false)
  const [agreePrivacy, setAgreePrivacy] = useState(false)
  const [enableAutopay, setEnableAutopay] = useState(false)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setPeriod(initialPeriod)
    setSelectedId(initialSlotId)
    setPeriodsCount(1)
    setAgreeOffer(false)
    setAgreeTerms(false)
    setAgreePersonalData(false)
    setAgreePrivacy(false)
    setEnableAutopay(false)
    setLoading(false)
  }, [open, initialPeriod, initialSlotId, planId, purchaseIntent])

  const planTitle = planId ? planIdToSubscriptionName(planId) : ""
  const isExtraSlot = purchaseIntent === "extra_slot"
  const userEmail = user?.email
  const slots = user?.artistSubscriptions ?? []
  const primaryId = user?.primaryArtistSlotId
  const slotId = isExtraSlot ? undefined : planId === "label" ? primaryId :
    selectedId ?? (slots.length === 1 ? slots[0].id : undefined)
  const slot = slots.find(s => s.id === slotId)
  const oneTime = isExtraSlot || Boolean(slot && slot.id !== primaryId)
  const needsSlot = !isExtraSlot && slots.length > 0
  const maxPeriods = getMaxPeriods(period)
  const pricePerMonth = planId
    ? period === "month"
      ? PLAN_PRICES[planId].priceMonth
      : PLAN_PRICES[planId].priceYearMonthly
    : 0
  const totalMonths = periodsCount * (period === "month" ? 1 : 12)
  const totalAmount = useMemo(
    () => (planId ? calculateTotalAmount(planId, period, periodsCount) : 0),
    [planId, period, periodsCount]
  )

  const canSubmit =
    !!planId &&
    !!userEmail?.trim() &&
    (!needsSlot || Boolean(slot && primaryId)) &&
    agreeOffer &&
    agreeTerms &&
    agreePersonalData &&
    agreePrivacy

  const handlePay = async () => {
    if (!planId || loading) return
    if (!canSubmit) {
      toast.error("Подтвердите все согласия и убедитесь, что вы вошли в кабинет")
      return
    }
    setLoading(true)
    try {
      const res = await fetch("/api/payments/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          planId,
          period,
          periodsCount,
          consentPublicOffer: true,
          consentTermsOfUse: true,
          consentPersonalData: true,
          consentPrivacyPolicy: true,
          enableRecurrent: !oneTime && enableAutopay,
          slotId,
          ...(isExtraSlot ? { purchaseIntent: "extra_slot" } : {}),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        confirmationUrl?: string
        error?: string
      }
      if (res.ok && data.confirmationUrl) {
        window.location.href = data.confirmationUrl
        return
      }
      toast.error(data.error || "Не удалось создать платёж")
    } catch {
      toast.error("Не удалось создать платёж")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader className="space-y-1.5 border-b py-5 pr-12 pl-4 text-left sm:pl-6">
          <DialogTitle>
            {isExtraSlot ? "Дополнительный слот артиста" : `Оплата - ${planTitle}`}
          </DialogTitle>
          {isExtraSlot ? (
            <DialogDescription className="text-pretty">
              Новый свободный слот тарифа {planTitle}. Текущие артисты и сроки их слотов не
              затрагиваются.
            </DialogDescription>
          ) : (
            <DialogDescription className="sr-only">Выберите срок и подтвердите условия оплаты.</DialogDescription>
          )}
        </DialogHeader>

        <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">
          {userEmail ? (
            <div className="rounded-xl bg-muted/40 px-3.5 py-2.5 text-sm [overflow-wrap:anywhere]">
              <span className="text-muted-foreground">Email: </span>
              <span className="font-medium">{userEmail}</span>
            </div>
          ) : (
            <p className="text-sm text-amber-600 dark:text-amber-400">
              Войдите в кабинет, чтобы оформить оплату.
            </p>
          )}

          {needsSlot && (
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="cab-payment-slot">Слот артиста</label>
              <select
                id="cab-payment-slot"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={slotId ?? ""}
                disabled={loading || slots.length === 1 || planId === "label"}
                onChange={(event) => {
                  setSelectedId(event.target.value)
                  setEnableAutopay(false)
                }}
              >
                <option value="" disabled>Выберите слот</option>
                {slots.map((s, i) => (
                  <option key={s.id} value={s.id}>
                    {s.artistName || `Свободный слот ${i + 1}`} · {s.subscriptionName}
                    {s.subscriptionExpiresAt ? ` до ${formatSubscriptionDay(s.subscriptionExpiresAt)}` : ""}
                  </option>
                ))}
              </select>
              {!primaryId ? (
                <p className="text-sm text-amber-600 dark:text-amber-400">Уточните основной слот в поддержке перед оплатой.</p>
              ) : slot && slot.subscriptionName !== planTitle ? (
                <p className="text-xs text-muted-foreground">
                  Тариф этого слота сменится на {planTitle}. Новый срок начнётся в день оплаты.
                </p>
              ) : null}
            </div>
          )}

          <div className="space-y-3">
            <p className="text-sm font-medium">Срок</p>
            <Tabs
              value={period}
              onValueChange={(v) => {
                setPeriod(v as Period)
                if (v === "year") setPeriodsCount(1)
              }}
            >
              <TabsList aria-label="Срок оплаты" className="cabinet-section-tabs grid w-full grid-cols-2">
                <TabsTrigger value="month" disabled={loading}>
                  Помесячно
                </TabsTrigger>
                <TabsTrigger value="year" disabled={loading}>
                  За год
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <select
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={periodsCount}
              onChange={(e) => setPeriodsCount(parseInt(e.target.value, 10))}
              disabled={loading}
              aria-label="Количество периодов"
            >
              {Array.from({ length: maxPeriods }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {formatPayPeriodOptionLabel(n, period, "ru")}
                </option>
              ))}
            </select>
            <p className="text-sm text-muted-foreground">
              {pricePerMonth.toLocaleString("ru-RU")} ₽/мес × {formatMonthsCountLabel(totalMonths, "ru")} ={" "}
              <span className="font-semibold whitespace-nowrap text-foreground">
                {totalAmount.toLocaleString("ru-RU")} ₽
              </span>
            </p>
          </div>

          <div className="space-y-3">
            <ConsentRow
              id="cab-agree-offer"
              checked={agreeOffer}
              onCheckedChange={setAgreeOffer}
              disabled={loading}
            >
              Я согласен с{" "}
              <DocLink href="/offer">публичной офертой и лицензионными условиями</DocLink>
            </ConsentRow>
            <ConsentRow
              id="cab-agree-terms"
              checked={agreeTerms}
              onCheckedChange={setAgreeTerms}
              disabled={loading}
            >
              Я согласен с <DocLink href="/terms">условиями использования</DocLink>
            </ConsentRow>
            <ConsentRow
              id="cab-agree-pd"
              checked={agreePersonalData}
              onCheckedChange={setAgreePersonalData}
              disabled={loading}
            >
              Я согласен на{" "}
              <DocLink href="/personal-data-consent">обработку персональных данных</DocLink>
            </ConsentRow>
            <ConsentRow
              id="cab-agree-privacy"
              checked={agreePrivacy}
              onCheckedChange={setAgreePrivacy}
              disabled={loading}
            >
              Я согласен с <DocLink href="/privacy">политикой конфиденциальности</DocLink>
            </ConsentRow>
          </div>

          {oneTime ? (
            <p className="rounded-xl border p-3.5 text-xs text-muted-foreground">
              Слот оплачивается разово. Настройки автопродления основной подписки сохранятся.
            </p>
          ) : !needsSlot || slot ? (
            <div className="rounded-xl border p-3.5 space-y-2">
              <ConsentRow
                id="cab-enable-autopay"
                checked={enableAutopay}
                onCheckedChange={setEnableAutopay}
                disabled={loading}
                labelClassName="font-medium"
              >
                Подключить автопродление
              </ConsentRow>
              <p className="pl-7 text-xs text-muted-foreground leading-relaxed">
                {enableAutopay
                  ? "При автопродлении с карты спишется стоимость выбранного количества периодов. Отключить можно здесь, в разделе Подписка, в любой момент, не позднее чем за 3 рабочих дня до списания. Если подписка не продлевается, размещённые релизы остаются в дистрибуции на условиях оферты (п. 4.13 и 11.3). Условия автопродления - в разделе 5 оферты. На форме оплаты могут быть недоступны SberPay и другие кошельки. Оплата проходит через ТБанк."
                  : "При смене тарифа прежнее автопродление отключится. Если вы продлеваете тот же тариф, следующее списание по действующей подписке перенесётся на конец оплаченного срока."}
              </p>
            </div>
          ) : null}
        </div>

        <div className="space-y-3 border-t px-4 py-4 sm:px-6">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Итого</span>
            <span className="text-xl font-semibold tabular-nums">
              {totalAmount.toLocaleString("ru-RU")} ₽
            </span>
          </div>
          <Button
            type="button"
            className="w-full"
            size="lg"
            disabled={!canSubmit || loading}
            onClick={() => void handlePay()}
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Создаём платёж…
              </>
            ) : (
              "Перейти к оплате"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function DocLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary hover:underline"
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </Link>
  )
}

function ConsentRow({
  id,
  checked,
  onCheckedChange,
  disabled,
  children,
  labelClassName,
}: {
  id: string
  checked: boolean
  onCheckedChange: (v: boolean) => void
  disabled?: boolean
  children: React.ReactNode
  labelClassName?: string
}) {
  return (
    <div className="flex items-start gap-3">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(v) => onCheckedChange(Boolean(v))}
        disabled={disabled}
        className="mt-0.5"
      />
      <label
        htmlFor={id}
        className={cn("min-w-0 cursor-pointer text-sm leading-snug [overflow-wrap:anywhere]", labelClassName)}
      >
        {children}
      </label>
    </div>
  )
}
