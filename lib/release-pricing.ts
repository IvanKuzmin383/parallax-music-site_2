import type { UploadDraftPayload } from "./upload-drafts"
import { MAX_AI_MASTERING_TRACKS } from "./ai-mastering-pricing"
import { formatMoscowDateString } from "./moscow-time"
import { getReleaseDateTierPriceRubFromIso, isShortReleaseDate } from "./release-date-tiers"
import { parseLocalDateFromYyyyMmDd, validateReleaseDateYyyyMmDd } from "./release-date-validation"
import { VERTICAL_VIDEO_MAX_COUNT } from "./vertical-video-pricing"
import {
  addonBundleItemsFromUploadDraftPayload, calculateUploadAddonBundleAmount, type UploadAddonBundleItem,
} from "./upload-addon-pricing"

export type ReleaseCoverage = {
  date: string | null
  dateRub: number
  items: UploadAddonBundleItem[]
  totalRub: number
}

export type ReleasePricingContext = {
  today: string
  prices: Partial<Record<UploadAddonBundleItem["type"], number>>
  coverage: ReleaseCoverage | null
}

type Selection = Pick<UploadDraftPayload, "addons" | "requestAiCover"> & { releaseDate?: string | null }

export function releaseDateError(
  releaseDate: string | null | undefined, today: Date, dateRetained: boolean, acceptShortReleaseDate: boolean
): string | null {
  const day = parseLocalDateFromYyyyMmDd(releaseDate ?? "")
  if (!day) return "Неверная дата релиза"
  if (dateRetained) return day < today ? "Дата публикации не может быть в прошлом" : null
  const error = validateReleaseDateYyyyMmDd(releaseDate, { today })
  if (error) return error
  return isShortReleaseDate(day, today) && !acceptShortReleaseDate
    ? "Подтвердите согласие на короткий срок релиза" : null
}

export function validBundleItems(items: UploadAddonBundleItem[]) {
  return items.every(({ type, quantity }) => Number.isSafeInteger(quantity) && quantity > 0 &&
    (type !== "ai_mastering" || quantity <= MAX_AI_MASTERING_TRACKS) &&
    (type !== "vertical_video" || quantity <= VERTICAL_VIDEO_MAX_COUNT))
}

/** Оплаченные позиции сохраняются за релизом. Одна услуга не оплачивает другую. */
export function quoteRelease(selection: Selection, context?: ReleasePricingContext | null) {
  const { releaseDate, ...payload } = selection
  const items = addonBundleItemsFromUploadDraftPayload(payload)
  const coverage = context?.coverage
  const dateRetained = Boolean(releaseDate && coverage?.date === releaseDate)
  const today = parseLocalDateFromYyyyMmDd(context?.today ?? formatMoscowDateString(new Date()))!
  const dateRub = dateRetained ? 0 : Math.max(0,
    getReleaseDateTierPriceRubFromIso(releaseDate, today) - (coverage?.dateRub ?? 0))
  const extraItems = items.map(({ type, quantity }) => {
    const paid = coverage?.items.find(item => item.type === type)?.quantity ?? 0
    return { type, quantity: quantity - paid }
  }).filter(item => item.quantity > 0)
  const { totalRub } = calculateUploadAddonBundleAmount(extraItems, context?.prices)
  const kopecks = Math.round(totalRub * 100)
  const addonsRub = kopecks / 100
  const amountRub = (dateRub * 100 + kopecks) / 100
  const valid = validBundleItems(items) && Number.isSafeInteger(dateRub * 100 + kopecks) && amountRub >= 0
  return { amountRub, dateRub, addonsRub, dateRetained, valid, extraItems }
}
