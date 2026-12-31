import type { PoolClient } from "pg"
import { clientQuery, query, queryOne } from "./database"
import { formatMoscowDateString } from "./moscow-time"
import { getReleaseDateTierPriceRubFromIso } from "./release-date-tiers"
import { parseLocalDateFromYyyyMmDd, toReleaseDateYyyyMmDd } from "./release-date-validation"
import { type Release, releasePayloadForPricing } from "./releases"
import { quoteRelease, validBundleItems, type ReleaseCoverage, type ReleasePricingContext } from "./release-pricing"
import { getServicePriceRubMap } from "./service-prices"
import { addonBundleItemsFromUploadDraftPayload } from "./upload-addon-pricing"
import type { UploadDraftPayload } from "./upload-drafts"

type Snapshot = ReleaseCoverage & { orderIds: string[] }
export type Payment = {
  id: string
  status: string
  total_amount: string
  created_at: string | Date
  upload_addon_bundle_payload_json: string | null
  incomplete: boolean
}

const review = { ok: false, status: 409, error: "Проверьте статус и состав оплаченных услуг в поддержке." } as const
const pending = { ok: false, status: 409, error: "Оплата ещё не подтверждена. Перед повтором проверьте статус заказа." } as const

/** Состав одного заказа. У старых заказов тариф даты восстанавливается на день оформления. */
export function readCharge(order: Payment) {
  try {
    const payload: UploadDraftPayload = JSON.parse(order.upload_addon_bundle_payload_json ?? "null")
    if (!payload?.addons || typeof payload.addons !== "object") return null
    const items = addonBundleItemsFromUploadDraftPayload(payload)
    const totalRub = Number(order.total_amount)
    if (!validBundleItems(items) || !Number.isSafeInteger(Math.round(totalRub * 100)) ||
        totalRub !== Math.round(totalRub * 100) / 100 || totalRub <= 0) return null
    const date = toReleaseDateYyyyMmDd(payload.releaseDate)
    const charge = payload.releaseCharge as { amountRub: number; dateRub: number } | undefined
    if (charge && charge.amountRub !== totalRub) return null
    const issued = parseLocalDateFromYyyyMmDd(formatMoscowDateString(new Date(order.created_at)))!
    const dateRub = charge ? charge.dateRub : items.length
      ? Math.min(totalRub, getReleaseDateTierPriceRubFromIso(date, issued))
      : totalRub
    if (!Number.isSafeInteger(dateRub) || dateRub < 0 || dateRub > totalRub ||
        (!date && dateRub > 0) || (!items.length && totalRub !== dateRub)) return null
    return { date, dateRub, totalRub, items }
  } catch {
    return null
  }
}

/** Проверяем все платежи релиза, включая доплаты, по их неизменяемому составу. */
export async function getReleasePricing(
  release: Release, userId: string, client?: PoolClient, prices?: ReleasePricingContext["prices"]
) {
  const saved = await queryOne<{ pricing_snapshot: Partial<Snapshot> | null }>(
    `SELECT pricing_snapshot FROM releases WHERE id = ? AND bundle_order_id IS NOT DISTINCT FROM ?::text
     AND date_trunc('milliseconds', updated_at) = ?::timestamptz`,
    [release.id, release.bundleOrderId ?? null, release.updatedAt], client)
  if (!saved) return { ok: false, status: 409, error: "Релиз изменился. Обновите страницу." } as const
  const previous = saved.pricing_snapshot
  const orderIds = new Set(previous?.orderIds ?? [])
  const ids = new Set(orderIds)
  if (release.bundleOrderId) ids.add(release.bundleOrderId)
  const snapshot: Snapshot = { date: previous?.date ?? null, dateRub: 0, items: [], totalRub: 0, orderIds: [] }
  if (ids.size) {
    const sql = `SELECT o.id, o.status, o.total_amount, o.created_at, o.upload_addon_bundle_payload_json,
       EXISTS (SELECT 1 FROM wallet_order_fulfillments w WHERE w.order_id = o.id AND w.state <> 'completed') AS incomplete
       FROM orders o WHERE o.id = ANY(?::text[]) AND o.user_id = ? AND o.release_id = ?
       AND o.order_type = 'upload_addon_bundle' ORDER BY o.id`
    const args = [[...ids], userId, release.id]
    // В транзакции уже заблокированы владелец и релиз. Не ждём блокировку заказа:
    // обработчик оплаты берёт её перед владельцем. Незавершённый платёж даст 409.
    const rows = client
      ? await clientQuery<Payment>(client, sql, args)
      : await query<Payment>(sql, args)
    if (rows.length !== ids.size) return review
    for (const order of rows) {
      if (order.incomplete || order.status === "pending") return pending
      if (order.status === "failed" && !orderIds.has(order.id)) continue
      if (order.status !== "paid") return review
      const charge = readCharge(order)
      if (!charge) return review
      // При переносе модератором у старого релиза уже есть согласованный день, но ещё нет списка заказов.
      if (!orderIds.has(order.id) && (!previous || previous.orderIds)) snapshot.date = charge.date
      snapshot.orderIds.push(order.id)
      snapshot.dateRub += charge.dateRub
      snapshot.totalRub = Math.round((snapshot.totalRub + charge.totalRub) * 100) / 100
      for (const item of charge.items) {
        const existing = snapshot.items.find(old => old.type === item.type)
        if (existing) existing.quantity += item.quantity
        else snapshot.items.push({ ...item })
      }
    }
  }
  const context: ReleasePricingContext = {
    prices: prices ?? await getServicePriceRubMap(),
    today: formatMoscowDateString(new Date()),
    coverage: previous || snapshot.orderIds.length
      ? { date: snapshot.date, items: snapshot.items, dateRub: snapshot.dateRub, totalRub: snapshot.totalRub }
      : null,
  }
  const quote = quoteRelease(releasePayloadForPricing(release), context)
  if (!quote.valid) return { ok: false, status: 400, error: "Проверьте количество выбранных услуг." } as const
  return { ok: true, context, quote, snapshot } as const
}

/** В исполнение передаём только новые позиции, без повторного заказа уже оплаченных услуг. */
export function releasePaymentPayload(release: Release, quote: ReturnType<typeof quoteRelease>) {
  const payload = releasePayloadForPricing(release)
  const selected = payload.addons
  const addons: UploadDraftPayload["addons"] = {}
  for (const { type, quantity } of quote.extraItems) {
    switch (type) {
      case "track_cover": addons.trackCover = { ...selected.trackCover, enabled: true }; break
      case "vertical_video": addons.verticalVideo = { ...selected.verticalVideo, enabled: true, videosCount: quantity }; break
      case "ai_mastering": addons.aiMastering = { ...selected.aiMastering, enabled: true, tracksCount: quantity }; break
      case "lyrics_sync": addons.lyricsSync = { ...selected.lyricsSync, enabled: true, tracksCount: quantity }; break
      case "yandex_videoshot": addons.yandexVideoshot = selected.yandexVideoshot; break
      case "yandex_videoshot_creation": addons.yandexVideoshotCreation = selected.yandexVideoshotCreation; break
      case "spotify_videoshot": addons.spotifyVideoshot = selected.spotifyVideoshot; break
    }
  }
  return {
    ...payload, addons, requestAiCover: Boolean(addons.trackCover && payload.requestAiCover),
    releaseCharge: { dateRub: quote.dateRub, amountRub: quote.amountRub },
  }
}
