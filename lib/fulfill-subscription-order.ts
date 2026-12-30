import type { PoolClient } from "pg"
import {
  getCabinetUserByEmail,
  setCabinetUserAutopay,
  updateCabinetUserSubscription,
} from "@/lib/cabinet-users"
import {
  applyPaidSubscriptionToArtistSlots,
  artistSubscriptionEnd,
  getPrimaryArtistSlot,
  listCabinetArtistSubscriptionsByUserId,
} from "@/lib/cabinet-artist-subscriptions"
import { isArtistSubscriptionSlotActive } from "@/lib/cabinet-upload-subscription-client"
import { isEmailConfigured, sendSubscriptionRegistrationEmail } from "@/lib/email"
import { isStaffNotificationConfigured, notifyStaffInBackground } from "@/lib/form-notifications"
import type { OrderSubscription } from "@/lib/orders"
import { parseServiceDetails } from "@/lib/order-service-details"
import { isPlanId, planIdToSubscriptionName } from "@/lib/plan-pricing"
import {
  deletePendingSubscriptionAutopay,
  getPendingSubscriptionAutopay,
  upsertPendingSubscriptionAutopay,
} from "@/lib/pending-subscription-autopay"
import { escapeHtml } from "@/lib/telegram"
import { clientExecute, clientQuery, queryOne, withTransaction } from "@/lib/database"
import { formatMoscowDateString, formatSubscriptionDay } from "@/lib/moscow-time"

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

// До регистрации у одного email ещё нет строки кабинета для FOR UPDATE.
async function lockGuestSubscription(client: PoolClient, email: string) {
  await clientQuery(client, "SELECT pg_advisory_xact_lock(706155, hashtext(?))", [email.trim().toLowerCase()])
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

  if (!email || !isPlanId(planIdMeta) || !["month", "year"].includes(periodMeta) || periodsCountMeta < 1) {
    throw new Error(`Уточните реквизиты заказа подписки ${orderId}`)
  }

  const planId = planIdMeta
  const subscriptionName = planIdToSubscriptionName(planId)
  const periodsCount = periodsCountMeta
  const monthsToAdd = periodMeta === "year" ? 12 * periodsCount : periodsCount
  const isRenewal = Boolean(order.isRecurringRenewal)
  const forceNewSlot = order.serviceDetails?.subscriptionPurchaseIntent === "extra_slot"
  const savedRebillId = params.tbankRebillId?.trim() || null
  const paymentTime = new Date(paidAt)

  const result = await withTransaction(async (client) => {
    // Все выдачи одного кабинета сериализуются до расчёта срока и выбора слота.
    if (!order.userId) await lockGuestSubscription(client, email)
    const user = await getCabinetUserByEmail(email, { lockIn: client })
    const claim = await queryOne<{ autopay_requested: boolean; due: string | null }>(
      `UPDATE orders SET subscription_fulfillment_started_at = NOW()
       WHERE id = ? AND order_type = 'subscription' AND status <> 'paid'
         AND subscription_fulfillment_started_at IS NULL
       RETURNING autopay_requested, to_char(renewal_due_day, 'YYYY-MM-DD') AS due`,
      [orderId], client
    )
    if (!claim) return null

    const slots = user ? await listCabinetArtistSubscriptionsByUserId(user.id, client) : []
    const primary = user && getPrimaryArtistSlot(user, slots)
    const slotId = order.serviceDetails?.slotId
    const primarySlotId = order.serviceDetails?.primarySlotId
    const slot = slotId !== undefined ? slots.find(s => s.id === slotId) : forceNewSlot ? null : primary
    const additional = forceNewSlot || Boolean(slot && slot.id !== primary?.id)
    const invalidTarget = (order.userId && order.userId !== user?.id) ||
      (primarySlotId && primarySlotId !== primary?.id) ||
      ((user?.primaryArtistSlotId || slots.length > 0) && !primary) ||
      (slotId !== undefined && (!order.userId || !slot || forceNewSlot)) ||
      (slotId === undefined && !forceNewSlot && slots.length > 1) ||
      (forceNewSlot && (!primary || !order.userId)) ||
      (additional && (subscriptionName === "Label" || isRenewal))
    const hasAutopayBinding = Boolean(savedRebillId) && claim.autopay_requested && !isRenewal && !additional
    // У старых рекуррентных заказов без расчётного дня нельзя доказать
    // принадлежность платежа действующему графику.
    const staleRenewal = isRenewal && (
      !user || !claim.due ||
      user.subscriptionName !== subscriptionName || !user.autopayEnabled || user.autopayPlanId !== planId ||
      user.autopayPeriod !== periodMeta || user.autopayPeriodsCount !== periodsCount ||
      (slot && (slot.subscriptionName !== subscriptionName || !slot.subscriptionExpiresAt ||
        !user.autopayNextChargeAt || new Date(slot.subscriptionExpiresAt).getTime() !== new Date(user.autopayNextChargeAt).getTime())) ||
      !user.autopayNextChargeAt || formatMoscowDateString(new Date(user.autopayNextChargeAt)) !== claim.due
    )
    // Поздняя разовая оплата другого тарифа тоже может сбросить новую привязку.
    const newerPayments = !isRenewal && !forceNewSlot
      ? await clientQuery<{ plan_id: string; service_details_json: string | null }>(client,
          `SELECT plan_id, service_details_json FROM orders
           WHERE order_type = 'subscription' AND status = 'paid' AND NOT is_recurring_renewal
             AND created_at > (SELECT created_at FROM orders WHERE id = ?)
             AND (user_id = ? OR (user_id IS NULL AND LOWER(user_email) = LOWER(?)))
           ORDER BY created_at DESC`,
          [orderId, user?.id ?? null, email])
      : []
    const latestForSlot = newerPayments.find(row => {
      const details = parseServiceDetails(row.service_details_json)
      if (details?.subscriptionPurchaseIntent === "extra_slot") return false
      return details?.slotId ? details.slotId === slot?.id : !additional
    })
    // Разовый платёж за тот же тариф продлевает срок без смены карты.
    const stalePurchase = latestForSlot && (claim.autopay_requested || latestForSlot.plan_id !== planId)
    if (invalidTarget || staleRenewal || stalePurchase) {
      // Мониторинг видит начатую выдачу без paid. Повторный webhook не должен
      // применить её к другому слоту или изменившемуся графику.
      await clientExecute(client,
        "UPDATE orders SET payment_id = ?, status = 'pending' WHERE id = ?", [paymentId, orderId])
      return { review: true } as const
    }
    if (!user) {
      if (hasAutopayBinding) {
        await upsertPendingSubscriptionAutopay({
          email, tbankRebillId: savedRebillId, planId, period: periodMeta, periodsCount,
        }, client)
      } else if (!forceNewSlot) {
        // Возврат на прежний тариф до регистрации не восстанавливает старую карту.
        const pending = await getPendingSubscriptionAutopay(email, client)
        if (pending && pending.planId !== planId) await deletePendingSubscriptionAutopay(email, client)
      }
      await clientExecute(client,
        "UPDATE orders SET status = 'paid', paid_at = ?, payment_id = ? WHERE id = ?",
        [paidAt, paymentId, orderId])
      return { review: false, user: null, hasAutopayBinding, currentExpires: null, newExpiresAt: null } as const
    }

    const currentExpires = slot?.subscriptionName === subscriptionName ? slot.subscriptionExpiresAt : null
    const newExpiresAt = artistSubscriptionEnd(paymentTime, monthsToAdd, currentExpires)
    const latest = slot || forceNewSlot || user.artistName?.trim() ? null : await queryOne<{ artist_name: string }>(
      `SELECT artist_name FROM tracks WHERE LOWER(user_id) = LOWER(?) AND TRIM(artist_name) <> ''
       ORDER BY created_at DESC LIMIT 1`,
      [user.email], client
    )
    const issued = await applyPaidSubscriptionToArtistSlots({
      userId: user.id,
      slot: slot ?? null,
      subscriptionName,
      subscriptionExpiresAt: newExpiresAt,
      subscriptionTrackLimit: user.subscriptionTrackLimit ?? null,
      artistName: forceNewSlot ? null : user.artistName?.trim() || latest?.artist_name,
    }, client)
    if (!user.primaryArtistSlotId) {
      await clientExecute(client, "UPDATE cabinet_users SET primary_artist_slot_id = ? WHERE id = ?",
        [primary?.id ?? issued.id, user.id])
    }
    if (!additional) {
      await updateCabinetUserSubscription(user.id, subscriptionName, newExpiresAt, user.subscriptionTrackLimit, client)
    }

    if (hasAutopayBinding) {
      await setCabinetUserAutopay(user.id, {
        tbankRebillId: savedRebillId,
        yookassaPaymentMethodId: null,
        autopayEnabled: true,
        autopayPlanId: planId,
        autopayPeriod: periodMeta,
        autopayPeriodsCount: periodsCount,
        autopayNextChargeAt: newExpiresAt,
        autopayLastReminderSentAt: null,
      }, client)
    } else if (!additional && user.autopayEnabled && user.autopayPlanId === planId) {
      // Продление того же тарифа вручную сдвигает дату без смены карты и периодичности.
      await clientExecute(client,
        `UPDATE cabinet_users SET autopay_next_charge_at = ?, autopay_last_reminder_sent_at = NULL
         WHERE id = ? AND autopay_enabled AND autopay_plan_id = ?`,
        [newExpiresAt, user.id, planId])
    }
    await clientExecute(client,
      "UPDATE orders SET status = 'paid', paid_at = ?, payment_id = ?, user_id = ? WHERE id = ?",
      [paidAt, paymentId, user.id, orderId])
    return { review: false, user, hasAutopayBinding, currentExpires, newExpiresAt } as const
  })
  if (!result) return
  if (result.review) {
    console.warn("[fulfill-subscription-order] Подтверждение заказа требует сверки", { orderId })
    if (isStaffNotificationConfigured()) {
      await notifyStaffInBackground({
        telegramMessage: `Банк подтвердил оплату подписки. Срок и тариф сохранены. Сверьте слот и график заказа ${escapeHtml(orderId)}.`,
        emailSubject: "[Parallax] Требуется сверка оплаты подписки",
        logContext: "payments/renewal-review",
      })
    }
    return
  }
  const { user, hasAutopayBinding, currentExpires, newExpiresAt } = result
  if (user) {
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
    const isRenewalTg = isRenewal || isArtistSubscriptionSlotActive(currentExpires, paymentTime)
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
        ? [`<b>Действует до:</b> ${formatSubscriptionDay(newExpiresAt)}`]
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
  await withTransaction(async (client) => {
    await lockGuestSubscription(client, email)
    const user = await getCabinetUserByEmail(email, { lockIn: client })
    if (!user?.subscriptionExpiresAt || user.id !== userId) return
    const pend = await getPendingSubscriptionAutopay(email, client)
    if (!pend?.tbankRebillId) return
    if (!user.autopayEnabled && isPlanId(pend.planId) && user.subscriptionName === planIdToSubscriptionName(pend.planId)) {
      await setCabinetUserAutopay(userId, {
        tbankRebillId: pend.tbankRebillId,
        yookassaPaymentMethodId: null,
        autopayEnabled: true,
        autopayPlanId: pend.planId,
        autopayPeriod: pend.period,
        autopayPeriodsCount: pend.periodsCount,
        autopayNextChargeAt: user.subscriptionExpiresAt,
        autopayLastReminderSentAt: null,
      }, client)
    }
    await deletePendingSubscriptionAutopay(email, client)
  })
}
