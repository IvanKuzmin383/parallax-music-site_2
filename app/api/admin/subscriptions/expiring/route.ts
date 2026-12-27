import { NextRequest, NextResponse } from "next/server"
import { format, differenceInCalendarDays } from "date-fns"
import { ru } from "date-fns/locale"
import { getAdminToken, verifySession } from "@/lib/auth"
import { cabinetUserHasAutopayBinding, getAllCabinetUsers, type CabinetUser } from "@/lib/cabinet-users"
import {
  calculateTotalAmount,
  isPlanId,
  subscriptionNameToPlanId,
} from "@/lib/plan-pricing"
import { escapeHtml } from "@/lib/telegram"
import {
  isStaffNotificationConfigured,
  notifyStaff,
} from "@/lib/form-notifications"

const DEFAULT_DAYS_AHEAD = 3

function getAutopayStatusLabel(user: {
  autopayEnabled?: boolean
  tbankRebillId?: string
  yookassaPaymentMethodId?: string
}): string {
  return user.autopayEnabled && cabinetUserHasAutopayBinding(user) ? "✅ подключено" : "❌ не подключено"
}

function formatAmountRub(amount: number): string {
  return `${Math.round(amount).toLocaleString("ru-RU")} ₽`
}

/** Сумма продления: из автоплатежа или оценка 1 мес. по текущему тарифу. */
function getSubscriptionAmountLabel(user: CabinetUser): string {
  if (
    user.autopayPlanId &&
    isPlanId(user.autopayPlanId) &&
    user.autopayPeriod &&
    user.autopayPeriodsCount != null
  ) {
    const total = calculateTotalAmount(user.autopayPlanId, user.autopayPeriod, user.autopayPeriodsCount)
    const periodWord = user.autopayPeriod === "year" ? "год" : "мес."
    return `${formatAmountRub(total)} (${user.autopayPeriodsCount} ${periodWord}.)`
  }

  const planId = subscriptionNameToPlanId(user.subscriptionName)
  if (planId) {
    const total = calculateTotalAmount(planId, "month", 1)
    return `~${formatAmountRub(total)} (1 мес.)`
  }

  return "-"
}

function appendSubscriptionUserLine(message: string, user: CabinetUser, suffix: string): string {
  const tariff = user.subscriptionName ?? "-"
  const amount = getSubscriptionAmountLabel(user)
  const autopayStatus = getAutopayStatusLabel(user)
  return (
    message +
    `• ${escapeHtml(user.email)} | тариф: ${escapeHtml(tariff)} | сумма: ${escapeHtml(amount)} | ${suffix} | автосписание: ${escapeHtml(
      autopayStatus
    )}\n`
  )
}

function isAuthorized(request: NextRequest): boolean {
  const url = new URL(request.url)
  const secretFromQuery = url.searchParams.get("secret")
  const secretEnv = process.env.SUBSCRIPTION_REMINDER_SECRET

  if (secretEnv && secretFromQuery && secretFromQuery === secretEnv) {
    return true
  }

  const token = getAdminToken(request)
  return verifySession(token)
}

export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  if (!isStaffNotificationConfigured()) {
    return NextResponse.json(
      {
        error:
          "Уведомления не настроены (Telegram или RESEND_API_KEY + RESEND_NOTIFY_EMAIL)",
      },
      { status: 500 }
    )
  }

  const url = new URL(request.url)
  const daysAheadParam = url.searchParams.get("days")
  const daysAhead = daysAheadParam ? Math.max(1, parseInt(daysAheadParam, 10) || DEFAULT_DAYS_AHEAD) : DEFAULT_DAYS_AHEAD

  const today = new Date()
  today.setHours(0, 0, 0, 0)

  try {
    const users = await getAllCabinetUsers()

    const expired: typeof users = []
    const expiringSoon: typeof users = []

    for (const user of users) {
      if (user.isDisabled) continue
      if (!user.subscriptionName || user.subscriptionName === "Fix" || !user.subscriptionExpiresAt) continue

      const expires = new Date(user.subscriptionExpiresAt)
      expires.setHours(0, 0, 0, 0)

      const diff = differenceInCalendarDays(expires, today)

      if (diff < 0) {
        expired.push(user)
      } else if (diff <= daysAhead) {
        expiringSoon.push(user)
      }
    }

    if (expired.length === 0 && expiringSoon.length === 0) {
      return NextResponse.json({
        ok: true,
        message: "Нет подписок, которые истекли или истекают в ближайшие дни",
        expired: 0,
        expiringSoon: 0,
      })
    }

    let message =
      "<b>Напоминание по подпискам ЛК</b>\n" +
      `<b>Дата:</b> ${escapeHtml(
        format(today, "d MMMM yyyy", {
          locale: ru,
        })
      )}\n` +
      `<b>Порог:</b> ${daysAhead} дн.\n\n`

    if (expired.length > 0) {
      message += "<b>❌ Уже истекли:</b>\n"
      for (const user of expired) {
        const expiresStr = format(new Date(user.subscriptionExpiresAt!), "d MMM yyyy", { locale: ru })
        message = appendSubscriptionUserLine(message, user, `до ${expiresStr}`)
      }
      message += "\n"
    }

    if (expiringSoon.length > 0) {
      message += "<b>⚠️ Истекают в ближайшие дни:</b>\n"
      for (const user of expiringSoon) {
        const expires = new Date(user.subscriptionExpiresAt!)
        const diff = differenceInCalendarDays(expires, today)
        const expiresStr = format(expires, "d MMM yyyy", { locale: ru })
        message = appendSubscriptionUserLine(
          message,
          user,
          `до ${expiresStr} (осталось ${diff} дн.)`
        )
      }
      message += "\n#подписки"
    }

    const delivered = await notifyStaff({
      telegramMessage: message,
      emailSubject: `[Parallax] Подписки: ${expired.length} истекли, ${expiringSoon.length} скоро`,
      logContext: "subscriptions/expiring",
    })

    if (!delivered.ok && !delivered.queued) {
      return NextResponse.json(
        {
          ok: false,
          error: "Не удалось отправить уведомление (Telegram и email)",
          expired: expired.length,
          expiringSoon: expiringSoon.length,
        },
        { status: 502 }
      )
    }

    return NextResponse.json(
      {
        ok: true,
        expired: expired.length,
        expiringSoon: expiringSoon.length,
        queued: delivered.queued,
        notifiedVia: {
          telegram: delivered.telegram,
          email: delivered.email,
        },
      },
      { status: 200 }
    )
  } catch (error) {
    console.error("Subscription reminder error:", error)
    return NextResponse.json(
      {
        ok: false,
        error: "Ошибка при формировании напоминания по подпискам",
      },
      { status: 500 }
    )
  }
}
