import { getAlbumById } from "./albums"
import { execute, normalizePgTimestamptz, query } from "./database"
import { formatMoscowDateString } from "./moscow-time"
import { parseLocalDateFromYyyyMmDd, resolveAlbumReleaseDateYyyyMmDd } from "./release-date-validation"
import { quoteRelease, releaseDateError } from "./release-pricing"
import { readCharge, type Payment } from "./release-pricing-server"
import { getReleaseByAlbumId } from "./releases"
import { getServicePriceRubMap } from "./service-prices"
import { getTrackById, getTracksByAlbumId } from "./tracks"
import { getUploadDraftByAlbumId, type UploadDraft } from "./upload-drafts"

const review = { ok: false, status: 409, error: "Проверьте статус и состав заказа в поддержке." } as const
const useRelease = { ok: false, status: 409, error: "Откройте актуальную карточку релиза в кабинете." } as const

export async function getLegacyAlbumContext(albumId: string, email: string, finalized = false) {
  const album = await getAlbumById(albumId)
  const missing = { ok: false, status: 404, error: "Альбом не найден" } as const
  if (!album || album.userId.toLowerCase() !== email.toLowerCase()) return missing
  const tracks = await getTracksByAlbumId(albumId)
  if (!tracks.length) return { ok: false, status: 400, error: "У альбома нет треков" } as const
  if (tracks.some(t => t.userId.toLowerCase() !== email.toLowerCase())) return missing
  if (tracks.some(t => t.releaseId) || await getReleaseByAlbumId(albumId)) return useRelease
  const date = resolveAlbumReleaseDateYyyyMmDd({
    albumReleaseDate: album.releaseDate, trackReleaseDates: tracks.map(t => t.releaseDate),
  })?.slice(0, 10)
  // albums/init создаёт upload_pending и при первой загрузке. Нужен след предыдущей отправки.
  const confirmed = Boolean(date && tracks.every(t => t.releaseDate?.slice(0, 10) === date) &&
    (finalized || tracks.some(t => t.status === "rejected" || t.fixPackCreditsCharged ||
      t.moderationNote?.trim() || t.moderationNotesHistory?.length)))
  return { ok: true, album, tracks, date, confirmed } as const
}

export function legacyDateError(date: string | undefined, retained: boolean) {
  const today = parseLocalDateFromYyyyMmDd(formatMoscowDateString(new Date()))!
  return releaseDateError(date, today, retained, true)
}

/** У старого черновика один заказ. Не теряем его при правках или повторном запросе оплаты. */
export async function getLegacyDraftPricing(draft: UploadDraft, userId: string, finalizeAlbum = false) {
  const finalized = finalizeAlbum && draft.kind === "album" && !!draft.albumId && draft.status === "finalized"
  if (!finalized && !["collecting", "awaiting_payment", "paid"].includes(draft.status)) {
    return { ok: false, status: 409, error: "Черновик уже закрыт." } as const
  }
  const { payload } = draft
  if (payload.releaseDate != null && typeof payload.releaseDate !== "string") {
    return { ok: false, status: 400, error: "Неверная дата релиза." } as const
  }
  const sourceId = typeof payload.sourceTrackId === "string" ? payload.sourceTrackId.trim() : ""
  const source = sourceId && draft.kind === "single" ? await getTrackById(sourceId) : null
  if (payload.sourceTrackId != null) {
    if (!source || source.userId.toLowerCase() !== draft.userId.toLowerCase()) {
      return { ok: false, status: 404, error: "Исходный трек для редактирования не найден." } as const
    }
    if (source.releaseId || (source.status !== "upload_pending" && source.status !== "rejected")) return useRelease
    if (source.albumId) {
      const albumDraft = await getUploadDraftByAlbumId(source.albumId)
      const confirmed = albumDraft?.status === "finalized" && albumDraft.kind === "album" &&
        albumDraft.userId.toLowerCase() === draft.userId.toLowerCase()
      const context = await getLegacyAlbumContext(source.albumId, draft.userId, confirmed)
      if (!context.ok) return context
      if (!context.confirmed) {
        return { ok: false, status: 409, error: "Сначала завершите загрузку альбома целиком." } as const
      }
    }
  }
  const album = draft.kind === "album" && draft.albumId
    ? await getLegacyAlbumContext(draft.albumId, draft.userId, finalized) : null
  if (album && !album.ok) return album
  const previous = source?.releaseDate?.trim().slice(0, 10) ?? album?.date
  const releaseDate = finalized ? previous : payload.releaseDate?.trim() || previous
  const retained = Boolean((source || album?.confirmed) && previous && parseLocalDateFromYyyyMmDd(previous) &&
    (previous === releaseDate || source?.releaseDate === releaseDate))

  // В старой версии PATCH мог сбросить bundle_order_id уже оплаченного заказа.
  const orders = await query<Payment & { user_id: string; payment_id: string | null }>(
    `SELECT o.id, o.user_id, o.payment_id, o.status, o.total_amount, o.created_at, o.upload_addon_bundle_payload_json,
       EXISTS (SELECT 1 FROM wallet_order_fulfillments w WHERE w.order_id = o.id AND w.state <> 'completed') AS incomplete
     FROM orders o WHERE o.order_type = 'upload_addon_bundle' AND o.draft_id = ? AND o.release_id IS NULL
       AND (o.status <> 'failed' OR o.id = ?)`, [draft.id, draft.bundleOrderId ?? null]
  )
  const [order] = orders
  if (orders.length > 1 || (order && order.user_id !== userId) ||
      (draft.bundleOrderId && order?.id !== draft.bundleOrderId)) return review
  if (order?.incomplete || order?.status === "pending") {
    return { ok: false, status: 409, error: "Оплата ещё не подтверждена. Проверьте статус заказа." } as const
  }
  const paid = order?.status === "paid" ? order : null
  const charge = paid && readCharge(paid)
  if (paid && !charge) return review
  if (paid && JSON.parse(paid.upload_addon_bundle_payload_json!).sourceTrackId !== payload.sourceTrackId) return review
  // Стандартный день тоже согласован, даже если в чеке платными были только услуги.
  const paidDate = charge?.date ?? null
  const quote = quoteRelease({ ...payload, releaseDate: retained ? previous : releaseDate }, {
    today: formatMoscowDateString(new Date()),
    prices: await getServicePriceRubMap(),
    coverage: {
      date: retained ? previous! : paidDate,
      dateRub: charge?.dateRub ?? 0,
      items: charge?.items ?? [],
      totalRub: charge?.totalRub ?? 0,
    },
  })
  if (!quote.valid) return { ok: false, status: 400, error: "Проверьте количество выбранных услуг." } as const
  if (paid && (quote.amountRub > 0 || quote.extraItems.length)) {
    return { ok: false, status: 409, error: "Изменились условия оплаченного заказа. Верните прежнюю дату и услуги или обратитесь в поддержку." } as const
  }
  return { ok: true, source, album, releaseDate: retained ? previous : releaseDate, retained, quote, paid } as const
}

/** Только выигравший запрос может передать заказ на списание с кошелька. */
export async function reserveLegacyDraftPayment(draft: UploadDraft, orderId: string | null) {
  const changed = await execute(
    `UPDATE upload_drafts SET status = ?, bundle_order_id = ?, updated_at = NOW()
     WHERE id = ? AND user_id = ? AND status = ? AND bundle_order_id IS NOT DISTINCT FROM ?::text
       AND date_trunc('milliseconds', updated_at) = ?::timestamptz`,
    [orderId ? "awaiting_payment" : "paid", orderId, draft.id, draft.userId, draft.status,
      draft.bundleOrderId ?? null, normalizePgTimestamptz(draft.updatedAt)]
  )
  return changed === 1
}
