"use client"

import { useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { format } from "date-fns"
import { ru } from "date-fns/locale"
import { Receipt } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { PageHeader } from "@/components/cabinet/shared/page-header"
import { EmptyState } from "@/components/cabinet/shared/empty-state"
import { StatusBadge } from "@/components/cabinet/shared/status-badge"
import { useCabinetSession } from "@/lib/cabinet/hooks/use-cabinet-session"
import { Spinner } from "@/components/ui/spinner"
import {
  WALLET_TOPUP_MAX_RUB,
  WALLET_TOPUP_MIN_RUB,
  WALLET_TOPUP_PRESETS_RUB,
} from "@/lib/wallet-topup-pricing"
import { cn } from "@/lib/utils"
import {
  isWithdrawalRecipientStatus,
  snapshotWithdrawalPayout,
  WITHDRAWAL_RECIPIENT_STATUSES,
  WITHDRAWAL_RECIPIENT_STATUS_LABELS,
  type WithdrawalRecipientStatus,
} from "@/lib/withdrawal-payout-calc"

type Tx = {
  id: string
  type: string
  typeLabel: string
  amount: number
  royaltyDelta: number
  walletDelta: number
  note: string | null
  createdAt: string
}

type WithdrawalRequest = {
  id: string
  amount: number
  status: string
  createdAt: string
}

export default function FinanceBalancePage() {
  const params = useSearchParams()
  const initialDialog = params.get("withdraw") === "1" ? "withdraw" : params.get("topup") === "1" ? "topup" : ""
  return <FinanceBalance key={initialDialog} initialDialog={initialDialog} />
}

function FinanceBalance({ initialDialog }: { initialDialog: "withdraw" | "topup" | "" }) {
  const { user, loading, refresh } = useCabinetSession()
  const walletBalance = user?.walletBalance ?? 0
  const totalRoyalties = user?.streamingBalance ?? 0

  const [transferOpen, setTransferOpen] = useState(false)
  const [amountStr, setAmountStr] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const [topupOpen, setTopupOpen] = useState(initialDialog === "topup")
  const [topupAmountStr, setTopupAmountStr] = useState("1000")
  const [topupSubmitting, setTopupSubmitting] = useState(false)

  const [withdrawOpen, setWithdrawOpen] = useState(initialDialog === "withdraw")
  const [withdrawalType, setWithdrawalType] = useState<"sbp" | "card">("sbp")
  const [phone, setPhone] = useState("")
  const [cardNumber, setCardNumber] = useState("")
  const [bank, setBank] = useState("")
  const [recipientName, setRecipientName] = useState("")
  const [withdrawSubmitting, setWithdrawSubmitting] = useState(false)
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([])

  const [txLoading, setTxLoading] = useState(true)
  const [transactions, setTransactions] = useState<Tx[]>([])

  const [recipientStatus, setRecipientStatus] = useState<WithdrawalRecipientStatus | "">("")
  const [withdrawalsState, setWithdrawalsState] = useState<"loading" | "ready" | "error">("loading")
  const reserved = withdrawals.reduce((sum, w) => sum + (w.status === "pending" ? w.amount : 0), 0)
  const hasPending = reserved > 0
  const royaltyBalance = Math.max(0, Math.floor((totalRoyalties - reserved) * 100 + 1e-7) / 100)
  const payout = recipientStatus ? snapshotWithdrawalPayout(royaltyBalance, recipientStatus) : null

  const [txRevision, setTxRevision] = useState(0)
  const [withdrawalsRevision, setWithdrawalsRevision] = useState(0)

  function loadTransactions() {
    setTxLoading(true)
    setTxRevision(value => value + 1)
  }

  function loadWithdrawals() {
    setWithdrawalsState("loading")
    setWithdrawalsRevision(value => value + 1)
  }

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function readTransactions() {
      try {
        const res = await fetch("/api/cabinet/finance/transactions", { credentials: "include", signal })
        if (!res.ok) throw new Error("transactions")
        const data = (await res.json()) as { transactions?: Tx[] }
        if (!signal.aborted) setTransactions(Array.isArray(data.transactions) ? data.transactions : [])
      } catch {
        if (!signal.aborted) setTransactions([])
      } finally {
        if (!signal.aborted) setTxLoading(false)
      }
    }
    void readTransactions()
    return () => controller.abort()
  }, [txRevision])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function readWithdrawals() {
      try {
        const res = await fetch("/api/cabinet/withdrawals", { credentials: "include", signal })
        if (!res.ok) throw new Error("withdrawals")
        const data = (await res.json()) as { requests: WithdrawalRequest[] }
        if (!Array.isArray(data.requests)) throw new Error("withdrawals")
        if (signal.aborted) return
        setWithdrawals(data.requests)
        setWithdrawalsState("ready")
      } catch {
        if (!signal.aborted) setWithdrawalsState("error")
      }
    }
    void readWithdrawals()
    return () => controller.abort()
  }, [withdrawalsRevision])

  const openTransfer = () => {
    setAmountStr(royaltyBalance > 0 ? String(royaltyBalance) : "")
    setTransferOpen(true)
  }

  const openTopup = () => {
    setTopupAmountStr("1000")
    setTopupOpen(true)
  }

  const handleTopup = async () => {
    const amount = Number(topupAmountStr.replace(",", ".").replace(/\s/g, ""))
    if (!Number.isFinite(amount) || amount < WALLET_TOPUP_MIN_RUB || amount > WALLET_TOPUP_MAX_RUB) {
      toast.error(
        `Укажите сумму от ${WALLET_TOPUP_MIN_RUB.toLocaleString("ru-RU")} до ${WALLET_TOPUP_MAX_RUB.toLocaleString("ru-RU")} ₽`
      )
      return
    }
    setTopupSubmitting(true)
    try {
      const res = await fetch("/api/cabinet/payments/wallet-topup/create", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        confirmationUrl?: string
        paymentUrl?: string
      }
      if (!res.ok) {
        toast.error(data.error ?? "Не удалось создать платёж")
        return
      }
      const url = data.confirmationUrl || data.paymentUrl
      if (!url) {
        toast.error("Не получена ссылка на оплату")
        return
      }
      window.location.href = url
    } catch {
      toast.error("Не удалось создать платёж")
    } finally {
      setTopupSubmitting(false)
    }
  }

  const openWithdraw = () => {
    setWithdrawalType("sbp")
    setPhone("")
    setCardNumber("")
    setBank("")
    setRecipientName("")
    setWithdrawOpen(true)
  }

  const handleTransfer = async () => {
    const amount = Number(amountStr.replace(",", "."))
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Укажите сумму больше 0")
      return
    }
    if (amount > royaltyBalance) {
      toast.error("Сумма больше доступных роялти")
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch("/api/cabinet/finance/royalty-to-balance", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string; amount?: number }
      if (!res.ok) {
        toast.error(data.error ?? "Не удалось перевести")
        return
      }
      toast.success(
        `Переведено ${(data.amount ?? amount).toLocaleString("ru-RU")} ₽ на баланс`
      )
      setTransferOpen(false)
      await refresh({ silent: true })
      loadTransactions()
    } catch {
      toast.error("Не удалось перевести")
    } finally {
      setSubmitting(false)
    }
  }

  const handleWithdraw = async () => {
    if (!recipientName.trim()) {
      toast.error("Заполните ФИО получателя")
      return
    }
    if (withdrawalType === "sbp" && !phone.trim()) {
      toast.error("Укажите телефон для СБП")
      return
    }
    if (withdrawalType === "card" && (!cardNumber.trim() || !bank.trim())) {
      toast.error("Укажите номер карты и банк")
      return
    }
    if (!recipientStatus || withdrawalsState !== "ready" || hasPending) return
    setWithdrawSubmitting(true)
    try {
      const res = await fetch("/api/cabinet/withdrawal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          amount: royaltyBalance,
          type: withdrawalType,
          recipientStatus,
          phone: withdrawalType === "sbp" ? phone : undefined,
          cardNumber: withdrawalType === "card" ? cardNumber : undefined,
          bank: withdrawalType === "card" ? bank : undefined,
          recipientName,
        }),
      })
      const result = (await res.json().catch(() => ({}))) as {
        success?: boolean
        error?: string
      }
      if (res.ok && result.success) {
        toast.success("Запрос на вывод отправлен")
        setWithdrawOpen(false)
        setRecipientStatus("")
        setPhone("")
        setCardNumber("")
        setBank("")
        setRecipientName("")
        await refresh({ silent: true })
        loadWithdrawals()
        loadTransactions()
      } else {
        toast.error(result.error || "Ошибка при отправке")
      }
    } catch {
      toast.error("Ошибка при отправке")
    } finally {
      setWithdrawSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }

  return (
    <div className="w-full max-w-none space-y-5">
      <PageHeader
        title="Финансы"
        description="Баланс кабинета, роялти и история операций"
      />

      <div className="grid gap-3 md:grid-cols-2">
        <Card className="gap-0 overflow-hidden py-0">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
                Баланс кабинета
              </p>
              <p className="text-2xl font-bold tabular-nums leading-none text-emerald-700 dark:text-emerald-400">
                {walletBalance.toLocaleString("ru-RU")} ₽
              </p>
              <p className="text-xs text-muted-foreground">
                Оплата услуг лейбла с баланса
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button type="button" size="sm" onClick={openTopup}>
                Пополнить
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="gap-0 overflow-hidden py-0">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
                Доступные роялти
              </p>
              <p className="text-2xl font-bold tabular-nums leading-none text-amber-700 dark:text-amber-400">
                {withdrawalsState === "ready" ? `${royaltyBalance.toLocaleString("ru-RU")} ₽` : "..."}
              </p>
              {withdrawalsState === "error" ? (
                <Button type="button" size="sm" variant="outline" onClick={() => loadWithdrawals()}>
                  Не удалось проверить заявки. Повторить
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {hasPending ? `В заявке на вывод ${reserved.toLocaleString("ru-RU")} ₽` : "Вывод или перевод на баланс кабинета"}
                </p>
              )}
              {royaltyBalance > 0 && royaltyBalance < 1000 ? (
                <p className="text-xs text-muted-foreground">
                  Минимальная сумма вывода - 1 000 ₽
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={openTransfer}
                disabled={withdrawalsState !== "ready" || royaltyBalance <= 0}
              >
                На баланс
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={openWithdraw}
                disabled={withdrawalsState !== "ready" || royaltyBalance < 1000 || hasPending}
              >
                {hasPending ? "Заявка в обработке" : "Вывод"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {withdrawals.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">Заявки на вывод</h2>
          <div className="cabinet-scroll max-h-48 space-y-2 overflow-y-auto overscroll-contain pr-1">
            {withdrawals.map((w) => (
              <Card key={w.id}>
                <CardContent className="flex items-center justify-between gap-3 pt-4">
                  <div className="min-w-0">
                    <p className="font-medium">{w.amount.toLocaleString("ru-RU")} ₽</p>
                    <p className="text-sm text-muted-foreground">
                      {format(new Date(w.createdAt), "d MMM yyyy", { locale: ru })}
                    </p>
                  </div>
                  <StatusBadge
                    status={
                      w.status === "completed"
                        ? "Исполнено"
                        : w.status === "pending"
                          ? "В процессе"
                          : "Отклонено"
                    }
                    kind="generic"
                  />
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      <section id="history" className="space-y-3">
        <h2 className="text-base font-semibold">История операций</h2>
        {txLoading ? (
          <div className="flex justify-center py-12">
            <Spinner className="h-6 w-6" />
          </div>
        ) : transactions.length === 0 ? (
          <EmptyState
            title="Операций пока нет"
            description="Здесь появится история начислений, переводов и списаний"
            icon={Receipt}
          />
        ) : (
          <div className="cabinet-scroll cabinet-panel overflow-x-auto rounded-xl">
            <table className="cabinet-table w-full min-w-[28rem] text-sm">
              <thead className="bg-sidebar">
                <tr className="border-b border-border/40 text-left text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Дата</th>
                  <th className="px-4 py-3 font-medium">Операция</th>
                  <th className="px-4 py-3 font-medium text-right">Сумма</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((t) => {
                  const signed =
                    t.walletDelta !== 0
                      ? t.walletDelta
                      : t.royaltyDelta !== 0
                        ? t.royaltyDelta
                        : t.amount
                  return (
                    <tr key={t.id} className="border-b border-border last:border-0">
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground">
                        {(() => {
                          try {
                            return format(new Date(t.createdAt), "d MMM yyyy, HH:mm", {
                              locale: ru,
                            })
                          } catch {
                            return t.createdAt
                          }
                        })()}
                      </td>
                      <td className="px-4 py-3">
                        <p>{t.typeLabel}</p>
                        {t.note ? (
                          <p className="text-xs text-muted-foreground">{t.note}</p>
                        ) : null}
                      </td>
                      <td
                        className={cn(
                          "px-4 py-3 text-right font-mono tabular-nums font-medium",
                          signed > 0
                            ? "text-emerald-700 dark:text-emerald-400"
                            : signed < 0
                              ? "text-amber-800 dark:text-amber-300"
                              : "text-foreground"
                        )}
                      >
                        {signed > 0 ? "+" : ""}
                        {signed.toLocaleString("ru-RU")} ₽
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialog open={topupOpen} onOpenChange={setTopupOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Пополнение баланса</DialogTitle>
            <DialogDescription>
              Оплата картой через Т-Банк. Минимум{" "}
              {WALLET_TOPUP_MIN_RUB.toLocaleString("ru-RU")} ₽, максимум{" "}
              {WALLET_TOPUP_MAX_RUB.toLocaleString("ru-RU")} ₽. Средства сразу появятся на
              балансе кабинета после оплаты
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {WALLET_TOPUP_PRESETS_RUB.map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  size="sm"
                  variant={topupAmountStr === String(preset) ? "default" : "outline"}
                  onClick={() => setTopupAmountStr(String(preset))}
                >
                  {preset.toLocaleString("ru-RU")} ₽
                </Button>
              ))}
            </div>
            <div className="space-y-2">
              <Label htmlFor="topup-amount">Сумма, ₽</Label>
              <Input
                id="topup-amount"
                inputMode="decimal"
                value={topupAmountStr}
                onChange={(e) => setTopupAmountStr(e.target.value)}
                placeholder="1000"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={topupSubmitting}
              onClick={() => setTopupOpen(false)}
            >
              Отмена
            </Button>
            <Button type="button" disabled={topupSubmitting} onClick={() => void handleTopup()}>
              {topupSubmitting ? <Spinner className="mr-1 h-4 w-4" /> : null}
              Перейти к оплате
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Перевод роялти на баланс</DialogTitle>
            <DialogDescription>
              Средства спишутся с роялти и сразу появятся на балансе кабинета. Доступно:{" "}
              {royaltyBalance.toLocaleString("ru-RU")} ₽
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="transfer-amount">Сумма, ₽</Label>
            <Input
              id="transfer-amount"
              inputMode="decimal"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="0"
            />
            <button
              type="button"
              className="text-xs text-primary hover:underline"
              onClick={() => setAmountStr(String(royaltyBalance))}
            >
              Перевести всё
            </button>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => setTransferOpen(false)}
            >
              Отмена
            </Button>
            <Button type="button" disabled={submitting} onClick={() => void handleTransfer()}>
              {submitting ? <Spinner className="mr-1 h-4 w-4" /> : null}
              Перевести
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
        <DialogContent className="flex max-h-[min(92vh,44rem)] w-[95vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <DialogHeader className="shrink-0 space-y-1.5 border-b border-border px-6 py-5 pr-12 text-left">
            <DialogTitle>Вывод роялти</DialogTitle>
            <DialogDescription>
              В заявку войдут все доступные роялти. Минимум до удержаний - 1 000 ₽.
            </DialogDescription>
          </DialogHeader>

          <div className="cabinet-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">
            <div className="space-y-5">
              <div className="rounded-lg border border-border bg-muted/25 px-4 py-3">
                <p className="text-xs text-muted-foreground">Сумма вывода</p>
                <p className="text-2xl font-semibold tabular-nums">
                  {royaltyBalance.toLocaleString("ru-RU")} ₽
                </p>
              </div>

              <div className="space-y-3">
                <Label htmlFor="withdraw-status">Статус получателя *</Label>
                <select
                  id="withdraw-status"
                  value={recipientStatus}
                  onChange={(e) => setRecipientStatus(isWithdrawalRecipientStatus(e.target.value) ? e.target.value : "")}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  required
                >
                  <option value="">Выберите статус</option>
                  {WITHDRAWAL_RECIPIENT_STATUSES.map((status) => (
                    <option key={status} value={status}>{WITHDRAWAL_RECIPIENT_STATUS_LABELS[status]}</option>
                  ))}
                </select>
                {payout && (
                  <div className="text-sm" aria-live="polite">
                    {recipientStatus === "individual" && (
                      <p className="text-muted-foreground">
                        НДФЛ {payout.payoutNdfl.toLocaleString("ru-RU")} ₽, страховые взносы {payout.payoutInsurance.toLocaleString("ru-RU")} ₽
                      </p>
                    )}
                    <p>Прогноз перечисления {payout.payoutNet.toLocaleString("ru-RU")} ₽</p>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <Label>Способ получения</Label>
                <RadioGroup
                  value={withdrawalType}
                  onValueChange={(v) => setWithdrawalType(v as "sbp" | "card")}
                  className="grid gap-2 sm:grid-cols-2"
                >
                  <label
                    htmlFor="withdraw-sbp"
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-3 transition-colors",
                      withdrawalType === "sbp" && "border-primary bg-primary/5"
                    )}
                  >
                    <RadioGroupItem value="sbp" id="withdraw-sbp" />
                    <span className="text-sm font-medium">СБП (телефон)</span>
                  </label>
                  <label
                    htmlFor="withdraw-card"
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-3 transition-colors",
                      withdrawalType === "card" && "border-primary bg-primary/5"
                    )}
                  >
                    <RadioGroupItem value="card" id="withdraw-card" />
                    <span className="text-sm font-medium">Банковская карта</span>
                  </label>
                </RadioGroup>
              </div>

              {withdrawalType === "sbp" ? (
                <div className="space-y-2">
                  <Label htmlFor="withdraw-phone">Телефон *</Label>
                  <Input
                    id="withdraw-phone"
                    placeholder="+7 (999) 123-45-67"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor="withdraw-card-number">Номер карты *</Label>
                    <Input
                      id="withdraw-card-number"
                      placeholder="0000 0000 0000 0000"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor="withdraw-bank">Банк *</Label>
                    <Input
                      id="withdraw-bank"
                      placeholder="Название банка"
                      value={bank}
                      onChange={(e) => setBank(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="withdraw-recipient">ФИО получателя *</Label>
                <Input
                  id="withdraw-recipient"
                  placeholder="Иванов Иван Иванович"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                />
              </div>
            </div>
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-border px-6 py-4 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={withdrawSubmitting}
              onClick={() => setWithdrawOpen(false)}
            >
              Отмена
            </Button>
            <Button
              type="button"
              disabled={withdrawSubmitting || !recipientStatus || withdrawalsState !== "ready" || royaltyBalance < 1000 || hasPending}
              onClick={() => void handleWithdraw()}
            >
              {withdrawSubmitting ? <Spinner className="mr-1 h-4 w-4" /> : null}
              Отправить заявку
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
