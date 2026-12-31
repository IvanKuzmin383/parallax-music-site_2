import type { PoolClient } from "pg"
import { withTransaction } from "@/lib/database"
import type { CabinetUser } from "@/lib/cabinet-users"
import {
  claimArtistForActiveSlot,
  listActiveCabinetArtistSubscriptionsByUserId,
} from "@/lib/cabinet-artist-subscriptions"
import { normalizeArtistForPolicy } from "@/lib/artist-name-normalize"
import { UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED } from "@/lib/cabinet-upload-subscription-client"

export { normalizeArtistForPolicy } from "@/lib/artist-name-normalize"

/**
 * Явные признаки нескольких исполнителей в одном поле (feat., соавторы и т. п.).
 * На тарифе Label не применяется.
 */
export function looksLikeMultiplePerformersInArtistField(artistName: string): boolean {
  const s = artistName.trim()
  if (!s) return false
  const patterns = [
    /\bfeat\.?\b/i,
    /\bft\.?\b/i,
    /\bfeaturing\b/i,
    /\bff\.?\b/i,
    /\s&\s/,
    /\s[×x]\s/i,
    /\s\/\s/,
    /\sи\s/,
    /\s\+\s/,
    /\s vs\.?\s/i,
    /при участии/i,
    /\bcollab\b/i,
    /\bw\/\s/i,
  ]
  return patterns.some((re) => re.test(s))
}

/**
 * Для всех тарифов кроме Label: один исполнитель на кабинет
 * (совпадает с уже загруженными релизами или с артистом в профиле, если релизов ещё нет).
 */
export function getUploadArtistPolicyViolation(
  user: Pick<CabinetUser, "subscriptionName" | "artistName">,
  incomingArtistName: string,
  existingTracks: { artistName: string }[]
): string | null {
  if (user.subscriptionName === "Label") return null

  const incomingNorm = normalizeArtistForPolicy(incomingArtistName)
  if (!incomingNorm) return null

  if (looksLikeMultiplePerformersInArtistField(incomingArtistName)) {
    return (
      "На вашем тарифе в поле 'Исполнитель' указывается один артист, без совместных релизов " +
      "(без feat., ft., &, приглашённых исполнителей и т. п.). На тарифе Label это разрешено."
    )
  }

  const normFromTrack = (t: { artistName: string }) => normalizeArtistForPolicy(t.artistName)
  const distinct = new Set(
    existingTracks.map(normFromTrack).filter((n) => n.length > 0)
  )

  if (distinct.size > 1) {
    return (
      "В кабинете уже есть релизы под разными исполнителями. На текущем тарифе допустим один исполнитель " +
      "на все релизы. Обратитесь в поддержку или перейдите на тариф Label."
    )
  }

  if (distinct.size === 1) {
    const canonicalNorm = [...distinct][0]
    if (incomingNorm !== canonicalNorm) {
      const display =
        existingTracks.find((t) => normFromTrack(t) === canonicalNorm)?.artistName ?? incomingArtistName.trim()
      return (
        `На вашем тарифе все релизы должны быть на одного исполнителя, как в уже загруженных треках: "${display}". ` +
        "Несколько разных исполнителей доступны на тарифе Label."
      )
    }
    return null
  }

  const profile = user.artistName?.trim()
  if (profile && incomingNorm !== normalizeArtistForPolicy(profile)) {
    return (
      `На вашем тарифе исполнитель релиза должен совпадать с артистом в профиле: "${profile}". ` +
      "Работа под разными именами исполнителя доступна на тарифе Label."
    )
  }

  return null
}

type UploadAccount = Pick<CabinetUser, "id" | "subscriptionName">

/** Проверка черновика и подготовки оплаты никогда не занимает слот. */
export async function checkUploadArtistSlots(
  user: UploadAccount,
  incomingArtistName: string,
  lockIn?: PoolClient,
): Promise<string | null> {
  return evaluateArtistSlots(user, incomingArtistName, undefined, lockIn)
}

/** Для отправки на модерацию участвует в транзакции вызывающего кода. */
export async function getUploadArtistPolicyViolationWithSlots(
  user: UploadAccount,
  incomingArtistName: string,
  client?: PoolClient,
): Promise<string | null> {
  return client
    ? evaluateArtistSlots(user, incomingArtistName, client)
    : withTransaction((tx) => evaluateArtistSlots(user, incomingArtistName, tx))
}

async function evaluateArtistSlots(
  user: UploadAccount,
  incomingArtistName: string,
  claimIn?: PoolClient,
  lockIn = claimIn,
): Promise<string | null> {
  const incomingNorm = normalizeArtistForPolicy(incomingArtistName)
  if (!incomingNorm) return "Укажите исполнителя"

  // Для тарифа Fix загрузка возможна без artist-slot подписок:
  // лимиты треков контролируются отдельной проверкой getEffectiveTrackLimit.
  if (user.subscriptionName === "Fix") {
    return null
  }
  const activeSlots = await listActiveCabinetArtistSubscriptionsByUserId(user.id, lockIn)
  if (activeSlots.length === 0) {
    return UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED
  }

  const hasLabelSlot = activeSlots.some((s) => s.subscriptionName === "Label")
  if (hasLabelSlot) return null

  if (looksLikeMultiplePerformersInArtistField(incomingArtistName)) {
    return (
      "На вашем тарифе в поле 'Исполнитель' указывается один артист, без совместных релизов " +
      "(без feat., ft., &, приглашённых исполнителей и т. п.). На тарифе Label это разрешено."
    )
  }

  const assigned = activeSlots.filter((s) => s.artistName && s.artistName.trim().length > 0)
  const hasArtistAssigned = assigned.some(
    (s) => normalizeArtistForPolicy(s.artistName ?? "") === incomingNorm
  )
  if (hasArtistAssigned) return null

  const free = activeSlots.find((slot) => !slot.artistName?.trim())
  if (free && (!claimIn || await claimArtistForActiveSlot(claimIn, free, incomingArtistName))) return null

  const artistList = assigned.map((s) => `"${s.artistName}"`).join(", ")
  return artistList
    ? `Доступные слоты артистов по вашим подпискам уже заняты: ${artistList}. Оплатите дополнительный тариф или используйте тариф Label.`
    : "Доступных слотов артистов по вашим подпискам нет. Оплатите дополнительный тариф или используйте тариф Label."
}
