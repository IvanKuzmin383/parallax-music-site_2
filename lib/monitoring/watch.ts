import { z } from "zod"
import { cronNames, type CronName, type Snapshot } from "./snapshot"

const minute = 60_000
export const defaultIntervals: Record<CronName, number> = {
  notifications: 1,
  "ai-mastering-cleanup": 15,
  "upload-drafts-cleanup": 60,
  "kyc-cleanup": 1440,
  "subscription-billing": 1440,
}

const labels = {
  site: "Доступность главной",
  probe: "Доступность данных мониторинга",
  database: "Подключение к БД",
  diskRead: "Доступность хранилища",
  disk: "Свободное место и inode",
  cronRead: "Получение данных о запусках задач",
  notifications: "Задача доставки уведомлений",
  "ai-mastering-cleanup": "Очистка AI-мастеринга и онлайн-мастеринга",
  "upload-drafts-cleanup": "Очистка временных загрузок",
  "kyc-cleanup": "Очистка KYC",
  "subscription-billing": "Планировщик подписок",
  autopayCalendar: "Календарь автоплатежей",
  stuckGeneration: "Задания генерации без изменений более 30 минут",
  workQueueRead: "Доступность проверки генераций и черновиков",
  queueRead: "Доступ к очереди уведомлений",
  failed: "Окончательные отказы доставки за 15 мин",
  delayed: "Задания с задержкой более 5 мин",
  backlog: "Размер очереди готовых к отправке уведомлений",
  forms: "Заявки без доставки по всем каналам",
  paymentsRead: "Доступность сверки заказов",
  paymentErrors: "Неуспешные заказы за 15 мин",
  pending: "Заказы в ожидании оплаты дольше часа",
  unfulfilled: "Оплаты и списания без подтверждённой выдачи более 10 мин",
  cleanupRead: "Доступность сверки файлов AI-мастеринга",
  cleanup: "Файлы AI-мастеринга для ручной сверки",
}
type Signal = keyof typeof labels
const incident = z.object({
  hits: z.number().int().min(0).max(2),
  open: z.boolean(),
  sent: z.boolean(),
  detail: z.string().max(200),
})
export const stateSchema = z.object({
  version: z.literal(1),
  origin: z.string(),
  since: z.number().nonnegative(),
  lastDeep: z.number().nonnegative().nullable(),
  lastReady: z.number().int().nonnegative().optional(),
  issues: z.partialRecord(z.enum(Object.keys(labels) as [Signal, ...Signal[]]), incident),
})
export type WatchState = z.infer<typeof stateSchema>

export function initialState(origin: string, now: number): WatchState {
  return { version: 1, origin, since: now, lastDeep: null, issues: {} }
}

export function needsDeepCheck(state: WatchState, now: number) {
  return state.lastDeep === null || state.lastDeep > now || now - state.lastDeep >= 5 * minute
}

export type Observation = {
  status: number
  retryAfter: boolean
  snapshot: Snapshot | null
  deep: boolean
}

export function observe(state: WatchState, sample: Observation, now: number,
                        intervals = defaultIntervals, minFreeBytes = 0) {
  const { status, retryAfter, snapshot: data, deep } = sample

  // Нет измерения - сохраняем прежний инцидент. Ноль означает подтверждённое восстановление.
  function check(key: Signal, bad: boolean, detail = "", threshold = 1) {
    const old = state.issues[key]
    if (!bad) {
      if (old?.open) old.hits = 0
      else delete state.issues[key]
      return
    }
    const hits = Math.min(2, (old?.hits ?? 0) + 1)
    state.issues[key] = { hits, detail, open: Boolean(old?.open) || hits >= threshold, sent: old?.sent ?? false }
  }
  function count(key: Signal, value: number, threshold = 1) {
    check(key, value >= threshold, String(value))
  }

  const available = status === 200 || (status === 503 && retryAfter && data?.maintenance === true)
  check("site", !available, status ? "HTTP " + status : "нет ответа", 2)
  // При полной недоступности сайта достаточно одной тревоги.
  if (available || data) check("probe", !data, "", 2)
  if (!data) return
  const billingOff = state.origin === "https://radioy.ru" && data.stageBillingOff === true
  if (billingOff) check("autopayCalendar", false)
  else if (data.missingAutopayCalendarYear !== undefined) {
    const year = data.missingAutopayCalendarYear
    check("autopayCalendar", year !== null, year ? `уточните переносы выходных на ${year} год` : "")
  }
  check("database", !data.database, "", 2)
  const unreadable = !data.disks || data.disks.some(d => d.freePercent === null || d.freeBytes === null)
  check("diskRead", unreadable, "", 2)
  const low = data.disks?.find(d =>
    (d.freePercent !== null && d.freePercent < 15) ||
    (d.freeBytes !== null && d.freeBytes < minFreeBytes) ||
    (d.inodesPercent !== null && d.inodesPercent < 15)
  )
  if (low || !unreadable) {
    const detail = low ? [
      low.kind, (low.freePercent ?? 0).toFixed(1) + "% свободно",
      Math.floor((low.freeBytes ?? 0) / 1024 ** 2) + " МиБ",
      low.inodesPercent === null ? "" : low.inodesPercent.toFixed(1) + "% inode",
    ].filter(Boolean).join(", ") : ""
    check("disk", Boolean(low), detail)
  }
  if (!data.database) return

  check("cronRead", !data.crons, "", 2)
  if (data.crons) {
    for (const name of cronNames) {
      if (name === "subscription-billing" && billingOff) {
        check(name, false)
        continue
      }
      const row = data.crons.find(r => r.name === name)
      const success = row?.lastSuccess ? Date.parse(row.lastSuccess) : state.since
      const late = now - success >= 2 * intervals[name] * minute
      check(name, row?.failed || late, row?.failed ? "ошибка запуска" : "пропущены два интервала")
    }
  }

  const queue = data.notifications
  check("queueRead", !queue, "", 2)
  if (queue) {
    // Один запуск обрабатывает до 48 заданий. Не поднимать тревогу из-за отдельной рассылки.
    const growing = state.lastReady !== undefined && queue.ready > state.lastReady
    check("backlog", queue.ready > 48 && (growing || !!state.issues.backlog?.open), String(queue.ready), 2)
    state.lastReady = queue.ready
    count("failed", queue.failed)
    count("delayed", queue.delayed)
    count("forms", queue.forms)
  }
  if (!deep) return
  if (data.workQueues !== undefined) {
    check("workQueueRead", !data.workQueues, "", 2)
    if (data.workQueues) count("stuckGeneration", data.workQueues.stalledTracks)
  }
  check("paymentsRead", !data.payments, "", 2)
  check("cleanupRead", data.cleanupReview == null, "", 2)
  if (data.payments) {
    count("paymentErrors", data.payments.failed, 3)
    count("pending", data.payments.pending)
    count("unfulfilled", data.payments.unfulfilled)
  }
  if (data.cleanupReview != null) count("cleanup", data.cleanupReview)
  if (data.payments && data.cleanupReview != null) state.lastDeep = now
}

export function pendingMessage(state: WatchState, now: number) {
  const lines: string[] = []
  for (const key of Object.keys(labels) as Signal[]) {
    const issue = state.issues[key]
    if (!issue?.open) continue
    if (!issue.hits) {
      lines.push((issue.sent ? "В норме" : "Сбой уже завершился") + " • " + labels[key])
    } else if (!issue.sent) {
      lines.push("Тревога • " + labels[key] + (issue.detail ? " - " + issue.detail : ""))
    }
  }
  if (!lines.length) return null
  const time = new Date(now).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })
  return [new URL(state.origin).host + " • " + time + " МСК", ...lines].join("\n")
}

// Только после подтверждения Telegram для всей сводки.
export function acknowledge(state: WatchState) {
  for (const key of Object.keys(labels) as Signal[]) {
    const issue = state.issues[key]
    if (!issue?.open) continue
    if (issue.hits) issue.sent = true
    else delete state.issues[key]
  }
}
