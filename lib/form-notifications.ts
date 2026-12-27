import { randomUUID } from "node:crypto"
import { query } from "./database"
import { getNotifyEmails, isEmailConfigured } from "@/lib/email"
import { isTelegramConfigured } from "@/lib/telegram"
import { drainNotifications, enqueueNotifications, wakeNotifications, type OutgoingNotification } from "@/lib/notification-outbox"

/** Convert Telegram HTML (<b>, newlines) to simple email HTML. */
export function telegramHtmlToEmailHtml(message: string): string {
  const body = message
    .replace(/<b>/gi, "<strong>")
    .replace(/<\/b>/gi, "</strong>")
    .replace(/\n/g, "<br/>")
  return `<div style="font-family:sans-serif;line-height:1.5">${body}</div>`
}

export function isStaffNotificationConfigured(): boolean {
  return (
    isTelegramConfigured() ||
    (isEmailConfigured() && getNotifyEmails().length > 0)
  )
}

/** @deprecated Use isStaffNotificationConfigured */
export const isFormNotificationConfigured = isStaffNotificationConfigured

type StaffMessage = {
  telegramMessage: string
  emailSubject: string
  emailHtml?: string
  logContext?: string
}

function channels(params: StaffMessage): OutgoingNotification[] {
  const messages: OutgoingNotification[] = []
  if (isTelegramConfigured()) messages.push({ channel: "staff_telegram", message: params.telegramMessage })
  const to = getNotifyEmails()
  if (isEmailConfigured() && to.length) {
    messages.push({
      channel: "email", to, subject: params.emailSubject,
      html: params.emailHtml ?? telegramHtmlToEmailHtml(params.telegramMessage),
    })
  }
  return messages
}

export async function notifyStaff(params: StaffMessage) {
  const messages = channels(params)
  const ids = await enqueueNotifications(messages)
  await drainNotifications({ ids })
  // Одновременно эти записи мог забрать планировщик.
  const states = ids.length ? await query<{channel: string; status: string}>(
    "SELECT channel, status FROM notification_outbox WHERE id = ANY(?::text[])", [ids]
  ) : []
  const sent = (channel: OutgoingNotification["channel"]) =>
    states.some(row => row.channel === channel && row.status === "sent")
  return {
    ok: states.some(row => row.status === "sent"),
    queued: states.some(row => row.status === "pending"),
    telegram: sent("staff_telegram"),
    email: sent("email"),
  }
}

/** Для форм достаточно принять заявку в постоянную очередь. Сбой канала не требует нового обращения. */
export async function deliverFormNotification(params: StaffMessage) {
  const ids = await enqueueNotifications(channels(params), randomUUID())
  wakeNotifications(ids)
  return { ok: ids.length > 0, queued: ids.length > 0 }
}

/** Дожидаемся записи в БД, сеть остаётся в фоне. Сбой оповещения не отменяет оплату. */
export async function notifyStaffInBackground(params: StaffMessage): Promise<void> {
  try {
    wakeNotifications(await enqueueNotifications(channels(params)))
  } catch {
    console.error("[staff-notify] queue unavailable", params.logContext ?? "staff")
  }
}
