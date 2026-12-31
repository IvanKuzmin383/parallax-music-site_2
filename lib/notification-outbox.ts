import { randomUUID } from "node:crypto"
import { execute, query, queryOne } from "./database"
import { autopayReminderWindow, subscriptionBillingAction } from "./subscription-notification-config"

export type OutgoingNotification =
  | { channel: "staff_telegram"; message: string }
  | { channel: "email"; to: string[]; subject: string; html: string; reminder?: { userId: string; due: string } }

export type DeliveryJob = {
  id: string
  channel: OutgoingNotification["channel"] | "artist_telegram"
  payload: OutgoingNotification | null
  user_id: string | null
  notification_id: string | null
  announcement_id: string | null
  attempts: number
  lease: string
}

type Outcome = "sent" | "skipped" | "failed" | "pending"
type Result = { status: Outcome; reason?: string; retryAfter?: number }
const MAX_ATTEMPTS = 7
const TIMEOUT_MS = 25_000

/** Все настроенные каналы сохраняются одним запросом до первого сетевого вызова. */
export async function enqueueNotifications(messages: OutgoingNotification[], formId?: string): Promise<string[]> {
  if (!messages.length) return []
  const ids = messages.map(message => formId ? "form:" + formId + ":" + message.channel : randomUUID())
  const params = messages.flatMap((message, index) => [
    ids[index], message.channel, JSON.stringify(message),
    message.channel === "email" ? message.reminder?.userId ?? null : null,
  ])
  await execute(
    `INSERT INTO notification_outbox (id,channel,payload,user_id) VALUES
     ${messages.map(() => "(?, ?, ?::jsonb, ?)").join(",")}`, params
  )
  return ids
}

async function telegramResult(res: Response): Promise<Result> {
  if (res.ok) return { status: "sent" }
  const retryable = res.status === 408 || res.status === 429 || res.status >= 500
  const body = res.status === 429 ? await res.json().catch(() => null) : null
  const delay = Number(body?.parameters?.retry_after)
  return {
    status: retryable ? "pending" : "failed",
    reason: "telegram_" + res.status,
    retryAfter: Number.isFinite(delay) ? Math.min(86400, delay) : undefined,
  }
}

async function deliver(job: DeliveryJob): Promise<Result> {
  if (job.channel === "artist_telegram") {
    const { sendQueuedCabinetTelegram } = await import("./cabinet-telegram")
    const response = await sendQueuedCabinetTelegram(job.id)
    return response ? telegramResult(response) : { status: "skipped" }
  }
  const data = job.payload
  if (!data || data.channel !== job.channel) return { status: "failed", reason: "invalid_payload" }
  if (data.channel === "staff_telegram") {
    const { sendTelegramMessage } = await import("./telegram")
    return telegramResult(await sendTelegramMessage(data.message))
  }
  const { sendStaffNotificationEmail } = await import("./email")
  if (data.reminder) {
    // Учитываем и старые задания. При повторе исходное письмо уже может опоздать.
    const window = autopayReminderWindow(new Date(data.reminder.due))
    if (!window) return { status: "skipped" }
    const active = await queryOne(
      `SELECT 1 FROM cabinet_users WHERE id = ? AND LOWER(email) = LOWER(?)
       AND autopay_enabled AND NOT COALESCE(is_disabled, FALSE)
       AND LOWER(subscription_name) = autopay_plan_id
       AND date_trunc('milliseconds', autopay_next_charge_at) = ?
       AND NOW() >= ?::timestamptz AND NOW() < ?::timestamptz`,
      [data.reminder.userId, data.to[0], data.reminder.due,
        new Date(window.opensAt).toISOString(), new Date(window.closesAt).toISOString()]
    )
    if (!active || Date.now() >= window.closesAt) return { status: "skipped" }
  }
  const mail = await sendStaffNotificationEmail({ ...data, idempotencyKey: job.id })
  return mail.ok ? { status: "sent" } : { status: "pending", reason: "email_failed" }
}

async function processJob(job: DeliveryJob, send: typeof deliver): Promise<Outcome> {
  let timer: ReturnType<typeof setTimeout> | undefined
  let result: Result
  try {
    result = await Promise.race([
      send(job),
      new Promise<Result>((resolve) => {
        timer = setTimeout(() => resolve({ status: "pending", reason: "timeout" }), TIMEOUT_MS)
      }),
    ])
  } catch {
    // Не сохранять текст ошибок провайдера, токены, адреса или пользовательские сообщения.
    result = { status: "pending", reason: "transport" }
  } finally {
    clearTimeout(timer)
  }
  const status = result.status === "pending" && job.attempts >= MAX_ATTEMPTS ? "failed" : result.status
  const delay = Math.max(result.retryAfter ?? 0, Math.min(3600, 60 * 2 ** (job.attempts - 1)))
  const changed = await execute(
    `UPDATE notification_outbox SET lease = NULL, status = ?, failure = ?,
       available_at = NOW() + ?::int * INTERVAL '1 second',
       finished_at = CASE WHEN ? THEN NULL ELSE NOW() END,
       payload = CASE WHEN ? OR (? AND id LIKE 'form:%') THEN payload ELSE NULL END
     WHERE id = ? AND lease = ? AND status = 'pending'`,
    [status, result.reason ?? null, delay, status === "pending", status === "pending", status === "failed", job.id, job.lease]
  )
  return changed === 1 ? status : "skipped"
}

export async function drainNotifications(
  options: { ids?: string[]; batches?: number; send?: typeof deliver } = {}
) {
  const counts = { sent: 0, skipped: 0, failed: 0, pending: 0 }
  const completed = new Set<string>()
  if (options.ids?.length === 0) return { counts, completed }
  if (!options.ids) {
    counts.failed += await execute(
      `UPDATE notification_outbox SET status='failed', finished_at=NOW(), lease=NULL,
        payload=CASE WHEN id LIKE 'form:%' THEN payload ELSE NULL END,
        failure=CASE WHEN expires_at<=NOW() THEN 'expired' ELSE 'attempt_limit' END
       WHERE status='pending' AND (expires_at<=NOW() OR attempts>=?)
         AND (lease IS NULL OR available_at<=NOW())`, [MAX_ATTEMPTS]
    )
    // Удаляем пару каналов одной формы вместе, иначе возможен ложный сигнал о потере заявки.
    await execute(`DELETE FROM notification_outbox
      WHERE finished_at < NOW() - INTERVAL '7 days' AND (id NOT LIKE 'form:%' OR split_part(id, ':', 2) IN (
        SELECT split_part(id, ':', 2) FROM notification_outbox WHERE id LIKE 'form:%'
        GROUP BY 1 HAVING COUNT(*)=COUNT(finished_at) AND MAX(finished_at) < NOW() - INTERVAL '7 days'
      ))`)
  }
  for (let i = 0; i < (options.batches ?? 1); i++) {
    // Никаких внешних запросов под блокировкой. После остановки процесса работу заберёт следующий запуск.
    const jobs = await query<DeliveryJob>(
      `WITH picked AS (
        SELECT id FROM notification_outbox
        WHERE status = 'pending' AND available_at <= NOW() AND expires_at > NOW() AND attempts < ?
          AND (?::text[] IS NULL OR id = ANY(?::text[]))
        ORDER BY available_at, id LIMIT 6 FOR UPDATE SKIP LOCKED
      ) UPDATE notification_outbox o SET lease=?, attempts=attempts+1,
          available_at=NOW() + INTERVAL '2 minutes'
        FROM picked WHERE o.id=picked.id
        RETURNING o.id,o.channel,o.payload,o.user_id,o.notification_id,o.announcement_id,o.attempts,o.lease`,
      [MAX_ATTEMPTS, options.ids ?? null, options.ids ?? null, randomUUID()]
    )
    await Promise.all(jobs.map(async (job) => {
      const status = await processJob(job, options.send ?? deliver)
      counts[status]++
      if (status === "sent") completed.add(job.id)
    }))
    if (jobs.length < 6) break
  }
  if (counts.failed) console.error("[notification-outbox] exhausted", counts.failed)
  return { counts, completed }
}

/** Формы контакта и демо не дублируются в чате. Невручённые сохраняются до очистки через 7 дней. */
export async function countUndeliveredForms() {
  const result = await queryOne<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM (
       SELECT split_part(id, ':', 2) FROM notification_outbox
       WHERE id LIKE 'form:%' GROUP BY 1 HAVING BOOL_AND(status = 'failed')
     ) AS undelivered`
  )
  return result?.total ?? 0
}

/** Первую попытку ускоряем после записи. Cron забирает пропущенные задачи и повторы. */
export function wakeNotifications(ids?: string[]) {
  if (ids?.length === 0) return
  void drainNotifications({ ids, batches: ids ? 1 : 4 }).catch(() => {
    console.error("[notification-outbox] background delivery unavailable")
  })
}

export async function queueEmail(message: Omit<Extract<OutgoingNotification, {channel: "email"}>, "channel">) {
  try {
    const data = { channel: "email" as const, ...message }
    if (message.reminder) {
      // Два одновременных запуска биллинга не должны отправить два письма за один срок.
      const { userId, due } = message.reminder
      if (subscriptionBillingAction(new Date(due), null, new Date()) !== "remind") {
        return { ok: true, skipped: true }
      }
      const id = "autopay:" + userId + ":" + due
      const created = await execute(
        `INSERT INTO notification_outbox (id,channel,user_id,payload) VALUES (?, 'email', ?, ?::jsonb)
         ON CONFLICT (id) DO NOTHING`, [id, userId, JSON.stringify(data)]
      )
      if (!created) return { ok: true, duplicate: true }
      const { completed, counts } = await drainNotifications({ ids: [id] })
      if (counts.skipped) return { ok: true, skipped: true }
      return { ok: true, queued: !completed.has(id) }
    }
    wakeNotifications(await enqueueNotifications([data]))
    return { ok: true, queued: true }
  } catch {
    console.error("[notification-outbox] email queue unavailable")
    return { ok: false, error: "notification_queue" }
  }
}
