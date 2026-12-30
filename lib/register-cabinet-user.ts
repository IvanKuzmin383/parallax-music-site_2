import { artistSubscriptionEnd, createCabinetArtistSubscriptionSlot } from "./cabinet-artist-subscriptions"
import { checkCabinetRegisterEligibility, isPaidSubscriptionOrder } from "./cabinet-register-eligibility"
import { createCabinetUser, getCabinetUserByEmail, updateCabinetUserSubscription } from "./cabinet-users"
import { clientExecute, withTransaction } from "./database"
import { consumeEmailVerificationCode } from "./email-verification"
import { applyFixPackCreditsOnRegister } from "./fulfill-fix-pack-order"
import { applyPendingSubscriptionAutopayOnRegister } from "./fulfill-subscription-order"
import { planIdToSubscriptionName } from "./plan-pricing"

/** Неверная попытка фиксируется. Сбой выдачи откатывает и кабинет, и расход верного кода. */
export async function registerCabinetUser(input: {
  email: string
  emailCode: string
  password: string
  artistName?: string
  telegram?: string
}) {
  const email = input.email.trim().toLowerCase()
  return withTransaction(async client => {
    // Проверка кода удерживает общую с гостевыми оплатами блокировку email до COMMIT.
    const verified = await consumeEmailVerificationCode(email, input.emailCode, client)
    if (!verified.ok) {
      const error = verified.error === "expired"
        ? "Срок действия кода истёк. Запросите новый."
        : verified.error === "too_many_attempts"
          ? "Слишком много неверных попыток. Запросите новый код."
          : "Неверный код подтверждения"
      return { ok: false, error, code: "EMAIL_CODE_INVALID", status: 400 } as const
    }

    const eligibility = await checkCabinetRegisterEligibility(email, client)
    if (!eligibility.ok) return eligibility
    const { eligiblePaidSubscriptions, eligiblePaidFixPacks } = eligibility
    const user = await createCabinetUser({
      email, password: input.password, artistName: input.artistName, telegram: input.telegram,
    }, client)

    const subscriptions = eligiblePaidSubscriptions.filter(isPaidSubscriptionOrder)
      .sort((a, b) => (a.paidAt ?? a.createdAt).localeCompare(b.paidAt ?? b.createdAt) || a.id.localeCompare(b.id))
    if (eligiblePaidFixPacks.length) {
      await applyFixPackCreditsOnRegister(user.id, email, eligiblePaidFixPacks, client)
    } else if (subscriptions.length) {
      // Как и ранее, каждая гостевая покупка даёт слот. Последний задаёт тариф кабинета.
      for (const order of subscriptions) {
        const claimed = await clientExecute(client,
          `UPDATE orders SET user_id = ? WHERE id = ? AND order_type = 'subscription'
             AND status = 'paid' AND user_id IS NULL AND LOWER(user_email) = ?`,
          [user.id, order.id, email])
        if (claimed !== 1) throw new Error("GUEST_SUBSCRIPTION_CHANGED")
        const months = (order.period === "year" ? 12 : 1) * (order.periodsCount ?? 1)
        const slot = await createCabinetArtistSubscriptionSlot({
          userId: user.id,
          artistName: user.artistName,
          subscriptionName: planIdToSubscriptionName(order.planId),
          subscriptionExpiresAt: artistSubscriptionEnd(new Date(order.paidAt ?? order.createdAt), months),
          subscriptionTrackLimit: user.subscriptionTrackLimit,
        }, client)
        if (order === subscriptions.at(-1)) {
          await clientExecute(client, "UPDATE cabinet_users SET primary_artist_slot_id = ? WHERE id = ?", [slot.id, user.id])
          await updateCabinetUserSubscription(user.id, slot.subscriptionName, slot.subscriptionExpiresAt,
            slot.subscriptionTrackLimit, client)
        }
      }
      await applyPendingSubscriptionAutopayOnRegister(user.id, email, client)
    }
    const registered = await getCabinetUserByEmail(email, { lockIn: client })
    if (registered?.id !== user.id) throw new Error("REGISTERED_USER_MISSING")
    return { ok: true, user: registered, paidOrders: [...eligiblePaidFixPacks, ...subscriptions] } as const
  })
}
