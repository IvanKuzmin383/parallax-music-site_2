"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { trackGoalOnce } from "@/lib/analytics"
import { paymentPurchaseType, pollPaymentReturn, type PaymentCheck } from "@/lib/payment-return"

type PaymentReturnStatusProps = {
  orderId: string
  cabinet?: boolean
  guest?: boolean
  continueHref?: string
  continueLabel?: string
  onPaid?: () => void
  onSupport?: () => void
}

export function PaymentReturnStatus(props: PaymentReturnStatusProps) {
  // При смене заказа сразу убираем предыдущий результат и завершаем его проверку.
  return <OrderCheck key={`${props.cabinet ? "cabinet" : "public"}:${props.orderId}`} {...props} />
}

function OrderCheck({
  orderId,
  cabinet = false,
  guest = false,
  continueHref = "/cabinet",
  continueLabel = "Перейти в кабинет",
  onPaid,
  onSupport,
}: PaymentReturnStatusProps) {
  const [view, setView] = useState<PaymentCheck["status"] | "checking">("checking")
  const onPaidRef = useRef(onPaid)
  useEffect(() => {
    onPaidRef.current = onPaid
  }, [onPaid])

  useEffect(() => {
    if (view !== "checking") return
    const controller = new AbortController()
    void pollPaymentReturn(orderId, cabinet, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setView(result.status)
      if (result.status !== "paid") return
      const orderType = paymentPurchaseType(result)
      if (orderType) trackGoalOnce(orderId, "purchase_success", { order_type: orderType, method: "card" })
      onPaidRef.current?.()
    })
    return () => controller.abort()
  }, [orderId, cabinet, view])

  return (
    <div
      className="space-y-4 rounded-xl border border-border/60 bg-card/60 p-6 text-center backdrop-blur"
      role="status"
      aria-live="polite"
    >
      {view === "checking" ? (
        <>
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" aria-hidden />
          <h2 className="text-lg font-semibold">Проверяем оплату</h2>
          <p className="text-sm text-muted-foreground">
            Ждём подтверждения от банка. Не оплачивайте заказ повторно.
          </p>
        </>
      ) : view === "paid" ? (
        <>
          <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" aria-hidden />
          <h2 className="text-lg font-semibold">Оплата подтверждена</h2>
          {guest ? (
            <p className="text-sm text-muted-foreground">
              Создайте кабинет на тот же email, который вы указали при оплате.
            </p>
          ) : null}
          <Button asChild>
            <Link replace href={guest ? "/cabinet?tab=register" : continueHref}>
              {guest ? "Создать кабинет" : continueLabel}
            </Link>
          </Button>
        </>
      ) : (
        <>
          <AlertCircle
            className={`mx-auto h-8 w-8 ${view === "failed" ? "text-destructive" : "text-amber-500"}`}
            aria-hidden
          />
          <h2 className="text-lg font-semibold">
            {view === "failed"
              ? "Оплата не завершена"
              : view === "waiting"
                ? "Платёж ещё обрабатывается"
                : "Не удалось проверить оплату"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {view === "invalid" ? "В ссылке нет корректного номера заказа. " : null}
            {view === "unavailable" ? "Статус заказа сейчас недоступен. " : null}
            Не оплачивайте заказ повторно. Проверьте операции в приложении банка.
            Если деньги списаны или статус остаётся неясным, обратитесь в поддержку.
          </p>
          {orderId ? <p className="break-all text-xs text-muted-foreground">Номер заказа: {orderId}</p> : null}
          <div className="flex flex-wrap justify-center gap-2">
            {view !== "invalid" ? (
              <Button type="button" variant="outline" onClick={() => setView("checking")}>
                Проверить статус ещё раз
              </Button>
            ) : null}
            {onSupport ? (
              <Button type="button" variant="ghost" onClick={onSupport}>
                Написать в поддержку
              </Button>
            ) : (
              <Button asChild variant="ghost">
                <Link href="/#contact">Контакты поддержки</Link>
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
