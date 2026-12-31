"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { milestones, type Milestone } from "@/lib/stage-conversions"

const endpoint = "/api/admin/stage-conversions"
type Count = { plan: string; milestone: Milestone; total: number; attributed: number }
const states = {
  pending: "В очереди",
  sending: "Отправка",
  checking: "Сверка с Метрикой",
  uploaded: "Файл принят",
  processed: "Обработано",
  failed: "Ошибка",
  review: "Проверить вручную",
  cancelled: "Отменено",
}
type JournalEntry = {
  order_id: string
  goal: string
  milestone: Milestone
  counter_id: string
  state: keyof typeof states
  attempts: number
  marker: string
  upload_id: string | null
  reason: string | null
  updated_at: string
  occurred_at: string
  available_at: string
  refunded: boolean
}

const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Moscow" })

function DeliveryJournal({ entries }: { entries: JournalEntry[] }) {
  if (!entries.length) return <p className="text-sm text-muted-foreground">Журнал отправки пока пуст</p>
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="mb-2 text-left font-medium">Журнал отправки · последние 50 записей · МСК</caption>
        <thead>
          <tr>
            {["Конверсия", "Цель и условие", "Заказ", "Статус", "Попытки", "Обновлено"].map(title =>
              <th className="px-2 py-2" key={title}>{title}</th>
            )}
          </tr>
        </thead>
        <tbody>
          {entries.map(row => (
            <tr key={row.order_id} className="border-t align-top">
              <td className="whitespace-nowrap p-2">{date.format(new Date(row.occurred_at))}</td>
              <td className="p-2">
                <code>{row.goal}</code>
                <div>{milestones[row.milestone]}</div>
                <div className="text-muted-foreground">Счётчик {row.counter_id}</div>
              </td>
              <td className="p-2"><code className="break-all">{row.order_id}</code></td>
              <td className="p-2">
                <strong>{states[row.state]}</strong>
                {row.refunded && <div>Возврат или отмена платежа</div>}
                {row.reason && <div className="text-amber-600 dark:text-amber-300">{row.reason}</div>}
                {row.upload_id && <div>Загрузка № {row.upload_id}</div>}
                {row.state === "review" && !row.upload_id &&
                  <div className="break-all">Комментарий в Метрике <code>{row.marker}</code></div>}
                {["pending", "checking", "uploaded"].includes(row.state) &&
                  <div>Следующая проверка с {date.format(new Date(row.available_at))}</div>}
              </td>
              <td className="p-2">{row.attempts}</td>
              <td className="whitespace-nowrap p-2">{date.format(new Date(row.updated_at))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function StageConversionSettings() {
  const [saved, setSaved] = useState<Milestone>()
  const [choice, setChoice] = useState<Milestone>("verified")
  const [counts, setCounts] = useState<Count[]>([])
  const [counter, setCounter] = useState<string | null>(null)
  const [journal, setJournal] = useState<JournalEntry[]>([])
  const [busy, setBusy] = useState(false)

  async function load() {
    setBusy(true)
    try {
      const response = await fetch(endpoint, { cache: "no-store" })
      if (!response.ok) throw new Error()
      const { rule, counts, counter, journal } = await response.json()
      setChoice(rule.milestone)
      setSaved(rule.milestone)
      setCounts(counts)
      setCounter(counter)
      setJournal(journal)
    } catch {
      toast.error("Не удалось загрузить условия конверсии")
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ milestone: choice }),
      })
      if (!response.ok) throw new Error()
      setSaved(choice)
      toast.success("Условие сохранено для новых покупателей")
    } catch {
      toast.error("Не удалось сохранить условие")
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="rounded-xl border p-4" onToggle={event => {
      if (event.currentTarget.open && !busy) void load()
    }}>
      <summary className="cursor-pointer font-medium">Яндекс Директ · условие конверсии на стейдже</summary>
      <p className="my-3 text-sm text-muted-foreground">
        Правило действует с первой оплаты подписки или Fix. Ранее оплатившие сохраняют своё условие.
        {saved && (counter ? " Настроена отправка в тестовый счётчик " + counter + "." : " Отправка отключена. Доступен предварительный подсчёт.")}
      </p>
      <fieldset disabled={busy || !saved} className="space-y-2">
        {Object.entries(milestones).map(([key, label]) => (
          <label key={key} className="flex items-center gap-2 text-sm">
            <input type="radio" name="milestone" checked={choice === key}
              onChange={() => setChoice(key as Milestone)} />
            {label}
          </label>
        ))}
      </fieldset>
      <div className="my-3 flex gap-2">
        <Button disabled={busy || !saved || choice === saved} onClick={save}>Сохранить</Button>
        <Button variant="outline" disabled={busy} onClick={load}>Обновить</Button>
      </div>
      {saved && <p className="text-sm">Для новых оплат действует условие «{milestones[saved]}»</p>}
      {saved && !counts.length && <p className="text-sm text-muted-foreground">Пока нет подходящих оплат</p>}
      {counts.map(row => (
        <p key={row.plan + row.milestone} className="text-sm">
          {row.plan} · {milestones[row.milestone]} · подходят {row.total}
          {counter && " · с меткой визита " + row.attributed}
        </p>
      ))}
      {saved && <DeliveryJournal entries={journal} />}
    </details>
  )
}
