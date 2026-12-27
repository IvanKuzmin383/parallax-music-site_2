import { addMonths, format } from "date-fns"
import { ru } from "date-fns/locale"
import {
  getCabinetUserByEmail,
  setCabinetUserAutopay,
  updateCabinetUserSubscription,
} from "@/lib/cabinet-users"
import { applyPaidSubscriptionToArtistSlots } from "@/lib/cabinet-artist-subscriptions"
import { isEmailConfigured, sendSubscriptionRegistrationEmail } from "@/lib/email"
import { isStaffNotificationConfigured, notifyStaffInBackground } from "@/lib/form-notifications"
import type { OrderSubscription } from "@/lib/orders"
import { updateOrderStatus } from "@/lib/orders"
import { isPlanId, planIdToSubscriptionName, type PlanId } from "@/lib/plan-pricing"
import {
  deletePendingSubscriptionAutopay,
  getPendingSubscriptionAutopay,
  upsertPendingSubscriptionAutopay,
} from "@/lib/pending-subscription-autopay"
import { escapeHtml } from "@/lib/telegram"
import { compareTimestampsDesc, execute, queryOne } from "@/lib/database"
import { getTracksByUserId } from "@/lib/tracks"

export type FulfillSubscriptionOrderParams = {
  order: OrderSubscription
  paymentId: string
  paidAt: string
  amountRub?: string
  /** RebillId из webhook Т‑Банка (привязка карты для автопродления). */
  tbankRebillId?: string | null
  provider?: "tbank" | "yookassa"
  /** ЮKassa: id сохранённого способа оплаты (legacy). */
  yookassaPaymentMethodId?: string | null
}

export async function fulfillSubscriptionOrder(params: FulfillSubscriptionOrderParams): Promise<void> {
  const { order, paymentId, paidAt } = params
  const orderId = order.id
  const amount = params.amountRub ?? order.totalAmount
  const provider = params.provider ?? "tbank"

  const email = order.userEmail?.trim().toLowerCase()
  const planIdMeta = order.planId
  const periodMeta = order.period as "month" | "year"
  const periodsCountMeta = order.periodsCount ?? 1

  // Одно уведомление получает право выдачи. Если процесс остановится,
  // начатое исполнение без paid нужно сверить вручную до повтора.
  const claim = await queryOne<{ autopay_requested: boolean }>(
    `UPDATE orders SET subscription_fulfillment_started_at = NOW()
     WHERE id = ? AND order_type = 'subscription' AND status <> 'paid'
       AND subscription_fulfillment_started_at IS NULL
     RETURNING autopay_requested`,
    [orderId]
  )
  if (!claim) return

  if (!email || !planIdMeta || !isPlanId(planIdMeta) || !periodMeta || periodsCountMeta < 1) {
    console.error("[fulfill-subscription-order] Invalid order subscription fields", {
      orderId,
      email,
      planIdMeta,
      periodMeta,
      periodsCountMeta,
    })
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })
    return
  }

  const planId: PlanId = planIdMeta
  const subscriptionName = planIdToSubscriptionName(planId)
  const periodsCount = periodsCountMeta
  const monthsToAdd = periodMeta === "year" ? 12 * periodsCount : periodsCount
  const isRenewal = Boolean(order.isRecurringRenewal)
  const forceNewSlot = order.serviceDetails?.subscriptionPurchaseIntent === "extra_slot"

  const savedRebillId = params.tbankRebillId?.trim() || null
  const hasAutopayBinding = Boolean(savedRebillId) && claim.autopay_requested && !isRenewal && !forceNewSlot

  const user = await getCabinetUserByEmail(email)
  if (isRenewal && (!user || (order.userId && order.userId !== user.id))) {
    throw new Error(`Уточните владельца заказа автопродления ${orderId}`)
  }
  let newExpiresAt: string | null = null
  let currentExpires: Date | null = null
  const now = new Date()

  if (user) {
    currentExpires =
      user.subscriptionName === subscriptionName && user.subscriptionExpiresAt
        ? new Date(user.subscriptionExpiresAt)
        : null

    let slotExpiresAt: string
    if (forceNewSlot) {
      // Доп. слот: срок от "сейчас", не наслаивать месяцы на конец основной подписки
      slotExpiresAt = addMonths(now, monthsToAdd).toISOString()
      const existingUserEnd = user.subscriptionExpiresAt
        ? new Date(user.subscriptionExpiresAt)
        : null
      const userEnd =
        existingUserEnd && !Number.isNaN(existingUserEnd.getTime()) && existingUserEnd > now
          ? existingUserEnd
          : now
      const slotEnd = new Date(slotExpiresAt)
      newExpiresAt = (userEnd > slotEnd ? userEnd : slotEnd).toISOString()
      // Не понижаем тариф юзера; Label / пустой / Fix - берём оплаченный
      const nextName =
        subscriptionName === "Label" || !user.subscriptionName || user.subscriptionName === "Fix"
          ? subscriptionName
          : user.subscriptionName
      await updateCabinetUserSubscription(
        user.id,
        nextName,
        newExpiresAt,
        user.subscriptionTrackLimit ?? null
      )
      await applyPaidSubscriptionToArtistSlots({
        userId: user.id,
        subscriptionName,
        subscriptionExpiresAt: slotExpiresAt,
        subscriptionTrackLimit: user.subscriptionTrackLimit ?? null,
        forceNewSlot: true,
      })
    } else {
      const baseDate = currentExpires && currentExpires > now ? currentExpires : now
      newExpiresAt = addMonths(baseDate, monthsToAdd).toISOString()
      slotExpiresAt = newExpiresAt

      await updateCabinetUserSubscription(
        user.id,
        subscriptionName,
        newExpiresAt,
        user.subscriptionTrackLimit ?? null
      )
      const tracks = await getTracksByUserId(user.email)
      const latestTrackArtist = [...tracks]
        .sort((a, b) => compareTimestampsDesc(a.createdAt, b.createdAt))
        .find((t) => t.artistName?.trim())?.artistName
      await applyPaidSubscriptionToArtistSlots({
        userId: user.id,
        subscriptionName,
        subscriptionExpiresAt: slotExpiresAt,
        subscriptionTrackLimit: user.subscriptionTrackLimit ?? null,
        preferredArtistNames: [user.artistName, latestTrackArtist],
      })
    }
    if (isRenewal) {
      // Не заменять карту и не включать отключённое продление по позднему webhook.
      // Продвинуть только график, которому принадлежит оплаченный период.
      await execute(
        `UPDATE cabinet_users u
         SET autopay_next_charge_at = ?, autopay_last_reminder_sent_at = NULL
         FROM orders o
         WHERE o.id = ? AND u.id = ? AND u.autopay_enabled AND NOT u.is_disabled
           AND u.autopay_plan_id = o.plan_id AND u.autopay_period = o.period
           AND u.autopay_periods_count = o.periods_count
           AND ((u.autopay_next_charge_at AT TIME ZONE 'Europe/Moscow')::date = o.renewal_due_day OR
             (o.renewal_due_day IS NULL AND
              (u.autopay_next_charge_at AT TIME ZONE 'Europe/Moscow')::date <=
              (o.created_at AT TIME ZONE 'Europe/Moscow')::date))`,
        [newExpiresAt, orderId, user.id]
      )
    } else if (hasAutopayBinding) {
      await setCabinetUserAutopay(user.id, {
        tbankRebillId: savedRebillId,
        yookassaPaymentMethodId: null,
        autopayEnabled: true,
        autopayPlanId: planId,
        autopayPeriod: periodMeta,
        autopayPeriodsCount: periodsCount,
        autopayNextChargeAt: newExpiresAt,
        autopayLastReminderSentAt: null,
      })
    }
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId, userId: user.id })
    const { tryNotifyPaymentSuccess } = await import("@/lib/cabinet-notifications")
    await tryNotifyPaymentSuccess({
      userKey: user.id,
      orderId,
      orderType: "subscription",
      amountRub: amount,
    })
    try {
      const { tryGrantReferralPaymentBonus } = await import("@/lib/cabinet-referrals")
      await tryGrantReferralPaymentBonus({
        referredUserId: user.id,
        order,
        provider,
      })
      const { tryEvaluateAchievements } = await import("@/lib/cabinet-achievements")
      await tryEvaluateAchievements(user.id)
    } catch (e) {
      console.error("[fulfill-subscription-order] referral/achievements hook failed", {
        orderId,
        e,
      })
    }
  } else {
    if (hasAutopayBinding) {
      await upsertPendingSubscriptionAutopay({
        email,
        tbankRebillId: savedRebillId,
        planId,
        period: periodMeta,
        periodsCount,
      })
    }
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })

    if (!isRenewal && isEmailConfigured()) {
      try {
        const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru").replace(/\/$/, "")
        const registerLink = `${baseUrl}/cabinet?tab=register&email=${encodeURIComponent(email)}`
        const mailResult = await sendSubscriptionRegistrationEmail(email, registerLink, subscriptionName)
        if (!mailResult.ok) {
          console.error("[fulfill-subscription-order] Registration email failed", {
            orderId,
            email,
            error: mailResult.error,
          })
        }
      } catch (err) {
        console.error("[fulfill-subscription-order] Registration email error", err)
      }
    }
  }

  try {
    const periodLabel = periodMeta === "year" ? "год" : "месяц"
    const isRenewalTg = isRenewal || Boolean(user && currentExpires && currentExpires > now)
    const title = user
      ? isRenewalTg
        ? "Продление подписки / тарифа"
        : "Выполнена оплата подписки"
      : "Выполнена оплата подписки (пользователь ещё не зарегистрирован)"
    const autopayLine =
      hasAutopayBinding ?
        user
          ? "<b>Автосписание:</b> подключено (Т‑Банк)"
          : "<b>Автосписание:</b> включается при регистрации в кабинете с этим email - привязка сохранена"
      : "<b>Автосписание:</b> новая привязка не создавалась"

    const messageLines = [
      `<b>${title}</b> (${provider})`,
      "",
      `<b>Тариф:</b> ${escapeHtml(subscriptionName)}`,
      ...(forceNewSlot ? ["<b>Тип:</b> дополнительный слот артиста"] : []),
      `<b>Email:</b> ${escapeHtml(email)}`,
      ...(newExpiresAt
        ? [`<b>Действует до:</b> ${format(new Date(newExpiresAt), "d MMM yyyy", { locale: ru })}`]
        : []),
      `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
      `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
      `<b>Периодичность:</b> ${periodLabel}`,
      `<b>Количество периодов:</b> ${periodsCount}`,
      `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
      autopayLine,
      "",
      "#подписка #оплата",
    ]

    if (isStaffNotificationConfigured()) {
      await notifyStaffInBackground({
        telegramMessage: messageLines.join("\n"),
        emailSubject: `[Parallax] Оплата подписки ${subscriptionName}: ${email}`,
        logContext: `payments/${provider}/webhook subscription`,
      })
    }
  } catch (err) {
    console.error("[fulfill-subscription-order] Notification error", err)
  }
}

/** При регистрации: применить отложенную привязку RebillId. */
export async function applyPendingSubscriptionAutopayOnRegister(userId: string, email: string): Promise<void> {
  const pend = await getPendingSubscriptionAutopay(email)
  if (!pend?.tbankRebillId) return

  const user = await getCabinetUserByEmail(email, { includeDisabled: true })
  if (!user?.subscriptionExpiresAt) return

  await setCabinetUserAutopay(userId, {
    tbankRebillId: pend.tbankRebillId,
    yookassaPaymentMethodId: null,
    autopayEnabled: true,
    autopayPlanId: pend.planId,
    autopayPeriod: pend.period,
    autopayPeriodsCount: pend.periodsCount,
    autopayNextChargeAt: user.subscriptionExpiresAt,
    autopayLastReminderSentAt: null,
  })
  await deletePendingSubscriptionAutopay(email)
}
