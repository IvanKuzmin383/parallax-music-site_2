import { promises as fs } from "fs"
import path from "path"
import { getCabinetUserByEmail, getCabinetUserById, updateCabinetUserPurchasedTracks } from "@/lib/cabinet-users"
import { activateSmartlinkPaid } from "@/lib/cabinet-smartlinks"
import { addToolsMasteringCredits } from "@/lib/tools-mastering-entitlement"
import { addToolsSlowedReverbCredits } from "@/lib/tools-slowed-reverb-entitlement"
import { addToolsStoryVideoCredits } from "@/lib/tools-story-video-entitlement"
import { isStaffNotificationConfigured, notifyStaffInBackground } from "@/lib/form-notifications"
import { execute } from "@/lib/database"
import { getOrderById, updateOrderStatus, type Order, type OrderPromotionService } from "@/lib/orders"
import { isServiceOrderType, upsertNewFulfillmentIfMissing } from "@/lib/service-fulfillments"
import { escapeHtml } from "@/lib/telegram"
import { markUploadDraftPaid } from "@/lib/upload-drafts"
import { getUploadsBasePath } from "@/lib/tracks"
import type { OrderServiceDetails } from "@/lib/order-service-details"

async function tryRecordServiceFulfillment(orderId: string, orderType: string) {
  if (!isServiceOrderType(orderType)) return
  try {
    await upsertNewFulfillmentIfMissing(orderId)
  } catch (e) {
    console.error("[fulfill-paid-order] service_fulfillments insert failed", { orderId, orderType, e })
  }
}

function orderServiceDetails(order: Order): OrderServiceDetails | undefined {
  if ("serviceDetails" in order) return order.serviceDetails
  return undefined
}

// Фиксируем уже полученную оплату до создания карточки. Только победитель
// перехода в paid запускает выдачу. При частичном сбое нужна сверка.
async function claimCatalogPayment(order: OrderPromotionService, paymentId: string, paidAt: string) {
  if (!paymentId || !order.userId) throw new Error("CATALOG_PAYMENT_INVALID")
  const updated = await execute(
    `UPDATE orders SET status = 'paid', paid_at = ?, payment_id = ?
     WHERE id = ? AND order_type = ? AND user_id = ? AND total_amount = ?
       AND status IN ('pending', 'failed') AND (payment_id IS NULL OR payment_id = ?)`,
    [paidAt, paymentId, order.id, order.orderType, order.userId, order.totalAmount, paymentId]
  )
  if (updated === 1) return true
  const current = await getOrderById(order.id)
  if (current?.status === "paid" && current.paymentId === paymentId &&
      current.orderType === order.orderType && current.userId === order.userId &&
      current.totalAmount === order.totalAmount) return false
  throw new Error("CATALOG_PAYMENT_CONFLICT")
}

function metaOrDetails(
  metadata: Record<string, string>,
  order: Order,
  key: "trackTitle" | "comment"
): string {
  const fromMeta = metadata[key]?.trim()
  if (fromMeta) return fromMeta
  const details = orderServiceDetails(order)
  if (key === "trackTitle") return details?.trackTitle?.trim() || ""
  return details?.comment?.trim() || ""
}

/** Только карточка и очередь исполнения. Повторять после ручной сверки оплаты и возвратов. */
export async function ensurePaidCatalogEntry(orderId: string, metadata: Record<string, string> = {}) {
  const order = await getOrderById(orderId)
  if (!order || order.status !== "paid" || !order.paymentId ||
      (order.orderType !== "business_music" && order.orderType !== "music_video") || !order.userId) {
    throw new Error("CATALOG_PAYMENT_UNCONFIRMED")
  }
  await upsertNewFulfillmentIfMissing(orderId)
  const details = order.serviceDetails
  const title = details?.trackTitle?.trim() || metadata.trackTitle?.trim()
  if (order.orderType === "business_music") {
    const { ensurePublickaPlacementFromOrder } = await import("@/lib/publicka")
    await ensurePublickaPlacementFromOrder({
      userId: order.userId,
      orderId,
      trackId: details?.trackId,
      title: title || "Трек для музыки для бизнеса",
      artist: details?.artistName,
    })
  } else {
    const { ensureVideoClipFromOrder } = await import("@/lib/video-clips")
    const comment = metaOrDetails(metadata, order, "comment")
    await ensureVideoClipFromOrder({
      userId: order.userId,
      orderId,
      title: title || "Видеоклип",
      fileUrl: details?.fileUrl?.trim() || (comment.startsWith("http") ? comment : null),
      comment: details?.comment?.trim() || comment || null,
      releaseDate: details?.releaseDate?.trim() || null,
      previewTimecodeSec: typeof details?.previewTimecodeSec === "number" ? details.previewTimecodeSec : null,
    })
  }
}

async function notifyStaff(
  telegramMessage: string,
  emailSubject: string,
  logContext: string,
  provider: "tbank" | "yookassa" | "wallet"
) {
  if (!isStaffNotificationConfigured()) return
  await notifyStaffInBackground({
    telegramMessage,
    emailSubject,
    logContext: `payments/${provider}/webhook ${logContext}`,
  })
}

async function notifyUserPaid(
  order: Order,
  amountRub: string | number,
  provider: "tbank" | "yookassa" | "wallet" = "tbank"
) {
  const { tryNotifyPaymentSuccess } = await import("@/lib/cabinet-notifications")
  const userKey =
    ("userId" in order && order.userId ? order.userId : null) ||
    ("userEmail" in order && order.userEmail ? order.userEmail : null)
  await tryNotifyPaymentSuccess({
    userKey,
    orderId: order.id,
    orderType: order.orderType,
    amountRub,
  })

  try {
    const { resolveCabinetUserId } = await import("@/lib/cabinet-notifications")
    const userId = await resolveCabinetUserId(userKey)
    if (userId) {
      const { tryGrantReferralPaymentBonus } = await import("@/lib/cabinet-referrals")
      await tryGrantReferralPaymentBonus({ referredUserId: userId, order, provider })
      const { tryEvaluateAchievements } = await import("@/lib/cabinet-achievements")
      await tryEvaluateAchievements(userId)

      const details = orderServiceDetails(order)
      if (provider !== "wallet" && details?.couponId) {
        const { markCouponUsed } = await import("@/lib/cabinet-coupons")
        await markCouponUsed({ couponId: details.couponId, orderId: order.id })
      }
    }
  } catch (e) {
    console.error("[fulfill-paid-order] gamification hook failed", { orderId: order.id, e })
  }
}

async function listAiMasteringFilenames(orderId: string): Promise<string[]> {
  try {
    const base = await getUploadsBasePath()
    const dir = path.join(base, "ai-mastering-orders", orderId)
    const names = await fs.readdir(dir)
    return names
      .filter((name) => /^track-\d+\.wav$/i.test(name))
      .sort((a, b) => parseInt(a.replace(/[^\d]/g, ""), 10) - parseInt(b.replace(/[^\d]/g, ""), 10))
  } catch {
    return []
  }
}

export type FulfillPaidOrderParams = {
  order: Order
  paymentId: string
  paidAt: string
  amountRub?: string
  metadata?: Record<string, string>
  provider?: "tbank" | "yookassa" | "wallet"
}

/**
 * Бизнес-логика после успешной оплаты (кроме подписки и Fix - у них отдельные fulfill).
 */
export async function fulfillPaidOrder(params: FulfillPaidOrderParams): Promise<void> {
  const { order, paymentId, paidAt } = params
  const orderId = order.id
  const amount = params.amountRub ?? order.totalAmount
  const metadata = params.metadata ?? {}
  const provider = params.provider ?? "tbank"

  if (order.orderType === "subscription") {
    console.error("[fulfill-paid-order] subscription must use fulfillSubscriptionOrder", orderId)
    return
  }

  if (order.orderType === "fix_pack") {
    console.error("[fulfill-paid-order] fix_pack must use fulfillFixPackOrder", orderId)
    return
  }

  if (order.orderType === "tracks_topup") {
    const updatedUser = await updateCabinetUserPurchasedTracks(order.userId, order.tracksCount)
    if (!updatedUser) {
      console.error("[fulfill-paid-order] User not found for tracks_topup", { orderId, userId: order.userId })
    }
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })

    const user = updatedUser ?? (await getCabinetUserById(order.userId))
    const email = user?.email ?? `userId=${order.userId}`
    await notifyStaff(
      [
        "<b>Выполнена оплата (тариф Fix)</b>",
        "",
        `<b>Пользователь:</b> ${escapeHtml(email)}`,
        `<b>Количество треков:</b> ${order.tracksCount}`,
        `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
        `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
        `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
        "",
        "#оплата #кабинет",
      ].join("\n"),
      `[Parallax] Оплата Fix: ${email}`,
      "tracks_topup",
      provider
    )
    await notifyUserPaid(order, amount, provider)
    return
  }

  if (order.orderType === "wallet_topup") {
    const { creditWalletTopup } = await import("@/lib/cabinet-balance")
    const creditAmount = Number(order.totalAmount)
    const credited = await creditWalletTopup({
      userId: order.userId,
      amount: creditAmount,
      orderId,
    })
    if (!credited.ok) {
      console.error("[fulfill-paid-order] wallet_topup credit failed", {
        orderId,
        userId: order.userId,
        error: credited.error,
      })
      throw new Error(`wallet_topup credit failed: ${credited.error}`)
    }
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })

    const user = await getCabinetUserById(order.userId)
    const email = user?.email ?? `userId=${order.userId}`
    await notifyStaff(
      [
        "<b>Пополнение баланса кабинета</b>",
        "",
        `<b>Пользователь:</b> ${escapeHtml(email)}`,
        `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
        `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
        `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
        "",
        "#wallet_topup #оплата #кабинет",
      ].join("\n"),
      `[Parallax] Пополнение баланса: ${email}`,
      "wallet_topup",
      provider
    )
    await notifyUserPaid(order, amount, provider)
    return
  }

  if (order.orderType === "tools_mastering_download") {
    const credits = Math.max(1, order.tracksCount || 1)
    const credited = await addToolsMasteringCredits(order.userId, credits)
    if (!credited) {
      console.error("[fulfill-paid-order] User not found for tools_mastering_download", {
        orderId,
        userId: order.userId,
      })
    }
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })

    const user = await getCabinetUserById(order.userId)
    const email = user?.email ?? `userId=${order.userId}`
    await notifyStaff(
      [
        `<b>Оплата: онлайн-мастеринг Tools (${provider})</b>`,
        "",
        `<b>Пользователь:</b> ${escapeHtml(email)}`,
        `<b>Кредитов:</b> ${credits}`,
        `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
        `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
        `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
        "",
        "#tools_mastering #оплата #кабинет",
      ].join("\n"),
      `[Parallax] Оплата онлайн-мастеринг: ${email}`,
      "tools_mastering_download",
      provider
    )
    await notifyUserPaid(order, amount, provider)
    return
  }

  if (order.orderType === "tools_story_video_download") {
    const credits = Math.max(1, order.tracksCount || 1)
    const credited = await addToolsStoryVideoCredits(order.userId, credits)
    if (!credited) {
      console.error("[fulfill-paid-order] User not found for tools_story_video_download", {
        orderId,
        userId: order.userId,
      })
    }
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })

    const user = await getCabinetUserById(order.userId)
    const email = user?.email ?? `userId=${order.userId}`
    await notifyStaff(
      [
        `<b>Оплата: сторис из трека Tools (${provider})</b>`,
        "",
        `<b>Пользователь:</b> ${escapeHtml(email)}`,
        `<b>Кредитов:</b> ${credits}`,
        `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
        `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
        `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
        "",
        "#tools_story_video #оплата #кабинет",
      ].join("\n"),
      `[Parallax] Оплата сторис из трека: ${email}`,
      "tools_story_video_download",
      provider
    )
    await notifyUserPaid(order, amount, provider)
    return
  }

  if (order.orderType === "tools_slowed_reverb_download") {
    const credits = Math.max(1, order.tracksCount || 1)
    const credited = await addToolsSlowedReverbCredits(order.userId, credits)
    if (!credited) {
      console.error("[fulfill-paid-order] User not found for tools_slowed_reverb_download", {
        orderId,
        userId: order.userId,
      })
    }
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })

    const user = await getCabinetUserById(order.userId)
    const email = user?.email ?? `userId=${order.userId}`
    await notifyStaff(
      [
        `<b>Оплата: Slowed / Reverb / Nightcore Tools (${provider})</b>`,
        "",
        `<b>Пользователь:</b> ${escapeHtml(email)}`,
        `<b>Кредитов:</b> ${credits}`,
        `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
        `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
        `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
        "",
        "#tools_slowed_reverb #оплата #кабинет",
      ].join("\n"),
      `[Parallax] Оплата Slowed/Reverb: ${email}`,
      "tools_slowed_reverb_download",
      provider
    )
    await notifyUserPaid(order, amount, provider)
    return
  }

  if (order.orderType === "tools_smartlink") {
    const smartlinkId = order.releaseId?.trim()
    if (smartlinkId) {
      const activated = await activateSmartlinkPaid(smartlinkId)
      if (!activated) {
        console.error("[fulfill-paid-order] smartlink not found for tools_smartlink", {
          orderId,
          smartlinkId,
        })
      }
    }
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })

    const user = await getCabinetUserById(order.userId)
    const email = user?.email ?? `userId=${order.userId}`
    await notifyStaff(
      [
        `<b>Оплата: смартлинк Tools (${provider})</b>`,
        "",
        `<b>Пользователь:</b> ${escapeHtml(email)}`,
        `<b>Смартлинк:</b> ${escapeHtml(smartlinkId || "-")}`,
        `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
        `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
        "",
        "#tools_smartlink #оплата #кабинет",
      ].join("\n"),
      `[Parallax] Оплата смартлинк: ${email}`,
      "tools_smartlink",
      provider
    )
    await notifyUserPaid(order, amount, provider)
    return
  }

  if (order.orderType === "ai_mastering") {
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })
    await tryRecordServiceFulfillment(orderId, order.orderType)

    const user = await getCabinetUserById(order.userId)
    const accountEmail = user?.email ?? `userId=${order.userId}`
    const trackTitles =
      metadata.trackTitles ||
      orderServiceDetails(order)?.trackTitles?.join(" | ") ||
      orderServiceDetails(order)?.originalFilenames?.join(" | ") ||
      (await listAiMasteringFilenames(orderId)).join(" | ") ||
      "-"
    const filesPath = metadata.aiMasteringFilesPath || `ai-mastering-orders/${orderId}`

    const contactLines: string[] = []
    if (order.contactEmail) contactLines.push(`<b>Контакт (email):</b> ${escapeHtml(order.contactEmail)}`)
    if (order.contactTelegram) contactLines.push(`<b>Контакт (Telegram):</b> ${escapeHtml(order.contactTelegram)}`)

    await notifyStaff(
      [
        `<b>Оплата: AI мастеринг (${provider})</b>`,
        "",
        `<b>Аккаунт:</b> ${escapeHtml(accountEmail)}`,
        ...contactLines,
        `<b>Файлы (каталог):</b> ${escapeHtml(filesPath)}`,
        `<b>Имена файлов:</b> ${escapeHtml(String(trackTitles))}`,
        `<b>Количество треков:</b> ${order.tracksCount}`,
        `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
        `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
        `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
        "",
        "#ai_mastering #оплата",
      ].join("\n"),
      `[Parallax] Оплата AI мастеринг: ${accountEmail}`,
      "ai_mastering",
      provider
    )
    await notifyUserPaid(order, amount, provider)
    return
  }

  if (order.orderType === "vertical_video") {
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })
    await tryRecordServiceFulfillment(orderId, order.orderType)

    const user = await getCabinetUserById(order.userId)
    const accountEmail = user?.email ?? `userId=${order.userId}`
    const unitPrice =
      metadata.unitPrice ||
      (order.tracksCount > 0 ?
        (parseFloat(order.totalAmount) / order.tracksCount).toFixed(2)
      : "-")

    await notifyStaff(
      [
        `<b>Оплата: вертикальные видео (${provider})</b>`,
        "",
        `<b>Аккаунт:</b> ${escapeHtml(accountEmail)}`,
        metaOrDetails(metadata, order, "trackTitle")
          ? `<b>Название трека:</b> ${escapeHtml(metaOrDetails(metadata, order, "trackTitle"))}`
          : null,
        `<b>Количество видео:</b> ${order.tracksCount}`,
        `<b>Цена за 1 видео:</b> ${escapeHtml(String(unitPrice))} RUB`,
        `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
        order.contactEmail ? `<b>Контакт:</b> ${escapeHtml(order.contactEmail)}` : null,
        order.contactTelegram ? `<b>Telegram:</b> ${escapeHtml(order.contactTelegram)}` : null,
        metaOrDetails(metadata, order, "comment")
          ? `<b>Комментарий:</b> ${escapeHtml(metaOrDetails(metadata, order, "comment"))}`
          : null,
        `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
        `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
        "",
        "#vertical_video #оплата",
      ]
        .filter(Boolean)
        .join("\n"),
      `[Parallax] Оплата вертикальные видео: ${accountEmail}`,
      "vertical_video",
      provider
    )
    await notifyUserPaid(order, amount, provider)
    return
  }

  if (order.orderType === "track_cover") {
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })
    await tryRecordServiceFulfillment(orderId, order.orderType)

    const user = await getCabinetUserById(order.userId)
    const accountEmail = user?.email ?? `userId=${order.userId}`

    await notifyStaff(
      [
        `<b>Оплата: обложка для трека (${provider})</b>`,
        "",
        `<b>Аккаунт:</b> ${escapeHtml(accountEmail)}`,
        metaOrDetails(metadata, order, "trackTitle")
          ? `<b>Название трека:</b> ${escapeHtml(metaOrDetails(metadata, order, "trackTitle"))}`
          : null,
        `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
        order.contactEmail ? `<b>Контакт:</b> ${escapeHtml(order.contactEmail)}` : null,
        order.contactTelegram ? `<b>Telegram:</b> ${escapeHtml(order.contactTelegram)}` : null,
        metaOrDetails(metadata, order, "comment")
          ? `<b>Комментарий:</b> ${escapeHtml(metaOrDetails(metadata, order, "comment"))}`
          : null,
        `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
        `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
        "",
        "#track_cover #оплата",
      ]
        .filter(Boolean)
        .join("\n"),
      `[Parallax] Оплата обложка: ${accountEmail}`,
      "track_cover",
      provider
    )
    await notifyUserPaid(order, amount, provider)
    return
  }

  if (
    order.orderType === "ai_cover" ||
    order.orderType === "yandex_videoshot" ||
    order.orderType === "yandex_videoshot_creation" ||
    order.orderType === "yandex_videoavatar" ||
    order.orderType === "spotify_videoshot" ||
    order.orderType === "business_music" ||
    order.orderType === "music_video" ||
    order.orderType === "lyrics_sync"
  ) {
    if (order.orderType === "business_music" || order.orderType === "music_video") {
      if (!await claimCatalogPayment(order, paymentId, paidAt)) return
      await ensurePaidCatalogEntry(orderId, metadata)
    } else {
      await updateOrderStatus(orderId, "paid", { paidAt, paymentId })
      await tryRecordServiceFulfillment(orderId, order.orderType)
    }

    const user = await getCabinetUserById(order.userId)
    const accountEmail = user?.email ?? `userId=${order.userId}`

    const config = {
      ai_cover: { title: "AI обложка для трека", hashtag: "#ai_cover" },
      yandex_videoshot: { title: "Загрузка видеошота в Яндекс Музыку", hashtag: "#yandex_videoshot" },
      yandex_videoshot_creation: {
        title: "Создание видеошота для Яндекс Музыки",
        hashtag: "#yandex_videoshot_creation",
      },
      yandex_videoavatar: {
        title: "Создание видеоаватара для Яндекс Музыки",
        hashtag: "#yandex_videoavatar",
      },
      spotify_videoshot: { title: "Видеошот для Spotify", hashtag: "#spotify_videoshot" },
      business_music: { title: "Музыка для бизнеса", hashtag: "#business_music" },
      music_video: { title: "Загрузка видеоклипа", hashtag: "#music_video" },
      lyrics_sync: { title: "Синхронизация текста (VK, Apple Music)", hashtag: "#lyrics_sync" },
    }[order.orderType]

    const details = orderServiceDetails(order)
    const fileUrl =
      order.orderType === "yandex_videoshot" ||
      order.orderType === "music_video" ||
      order.orderType === "lyrics_sync"
        ? details?.fileUrl?.trim() || ""
        : ""
    const trackLabel =
      order.orderType === "yandex_videoshot" || order.orderType === "lyrics_sync"
        ? "Ссылка на трек"
        : order.orderType === "yandex_videoshot_creation"
          ? "Трек / демо"
          : "Название трека"
    const commentLabel =
      order.orderType === "yandex_videoshot_creation" ? "Пожелания" : "Комментарий"
    const lyricsText = order.orderType === "lyrics_sync" ? details?.lyricsText?.trim() || "" : ""
    await notifyStaff(
      [
        `<b>Оплата: ${config.title} (${provider})</b>`,
        "",
        `<b>Аккаунт:</b> ${escapeHtml(accountEmail)}`,
        metaOrDetails(metadata, order, "trackTitle")
          ? `<b>${trackLabel}:</b> ${escapeHtml(metaOrDetails(metadata, order, "trackTitle"))}`
          : null,
        fileUrl
          ? `<b>${order.orderType === "lyrics_sync" ? "Финальная запись" : "Ссылка на видео"}:</b> ${escapeHtml(fileUrl)}`
          : null,
        lyricsText ? `<b>Текст песни:</b>\n<pre>${escapeHtml(lyricsText)}</pre>` : null,
        details?.videoDirection?.trim()
          ? `<b>Направление:</b> ${escapeHtml(details.videoDirection.trim())}`
          : null,
        details?.referencesUrl?.trim()
          ? `<b>Исходники / референсы:</b> ${escapeHtml(details.referencesUrl.trim())}`
          : null,
        details?.isrc?.trim() ? `<b>ISRC:</b> ${escapeHtml(details.isrc.trim())}` : null,
        details?.upc?.trim() ? `<b>UPC:</b> ${escapeHtml(details.upc.trim())}` : null,
        `<b>Сумма:</b> ${escapeHtml(String(amount))} RUB`,
        order.contactEmail ? `<b>Контакт:</b> ${escapeHtml(order.contactEmail)}` : null,
        order.contactTelegram ? `<b>Telegram:</b> ${escapeHtml(order.contactTelegram)}` : null,
        metaOrDetails(metadata, order, "comment")
          ? `<b>${commentLabel}:</b> ${escapeHtml(metaOrDetails(metadata, order, "comment"))}`
          : null,
        `<b>ID заказа:</b> ${escapeHtml(orderId)}`,
        `<b>ID платежа:</b> ${escapeHtml(paymentId)}`,
        "",
        `${config.hashtag} #оплата`,
      ]
        .filter(Boolean)
        .join("\n"),
      `[Parallax] Оплата ${config.title}: ${accountEmail}`,
      order.orderType,
      provider
    )
    await notifyUserPaid(order, amount, provider)
    return
  }

  if (order.orderType === "upload_addon_bundle") {
    await updateOrderStatus(orderId, "paid", { paidAt, paymentId })
    await tryRecordServiceFulfillment(orderId, order.orderType)
    if (order.draftId) {
      await markUploadDraftPaid(order.draftId, orderId)
    }
    if (order.releaseId) {
      const { markReleasePaid } = await import("@/lib/releases")
      await markReleasePaid(order.releaseId, orderId)
    }
    await notifyUserPaid(order, amount, provider)
    return
  }

  console.error("[fulfill-paid-order] Unhandled order type", order.orderType, orderId)
}
