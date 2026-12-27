import crypto from "crypto"
import { query, queryOne, execute, normalizePgTimestamptz, clientQuery, withTransaction } from "./database"
import { formatMoscowDateString } from "./moscow-time"
import { TRACK_COVER_PRICE_RUB } from "./track-cover-pricing"
import { getVerticalVideoUnitPrice } from "./vertical-video-pricing"
import { AI_MASTERING_PRICE_RUB, MAX_AI_MASTERING_TRACKS } from "./ai-mastering-pricing"
import { YANDEX_VIDEOSHOT_PRICE_RUB } from "./yandex-videoshot-pricing"
import { YANDEX_VIDEOSHOT_CREATION_PRICE_RUB } from "./yandex-videoshot-creation-pricing"
import { YANDEX_VIDEOAVATAR_PRICE_RUB } from "./yandex-videoavatar-pricing"
import { SPOTIFY_VIDEOSHOT_PRICE_RUB } from "./spotify-videoshot-pricing"
import { LYRICS_SYNC_PRICE_RUB } from "./lyrics-sync-pricing"
import {
  parseServiceDetails,
  stringifyServiceDetails,
  type OrderServiceDetails,
} from "./order-service-details"

export type { OrderServiceDetails } from "./order-service-details"

export type OrderType =
  | "subscription"
  | "fix_pack"
  | "tracks_topup"
  | "ai_mastering"
  | "tools_mastering_download"
  | "tools_story_video_download"
  | "tools_slowed_reverb_download"
  | "tools_smartlink"
  | "vertical_video"
  | "track_cover"
  | "ai_cover"
  | "yandex_videoshot"
  | "yandex_videoshot_creation"
  | "yandex_videoavatar"
  | "spotify_videoshot"
  | "business_music"
  | "music_video"
  | "lyrics_sync"
  | "wallet_topup"
  | "upload_addon_bundle"

export type OrderStatus = "pending" | "paid" | "failed"

export interface OrderBase {
  id: string
  status: OrderStatus
  paymentId?: string
  draftId?: string
  releaseId?: string
  createdAt: string
  paidAt?: string
}

export interface OrderSubscription extends OrderBase {
  orderType: "subscription"
  userEmail: string
  telegram?: string
  planId: string
  period: string
  periodsCount: number
  totalAmount: string
  userId?: string
  /** Автопродление (рекуррент), не первичная оплата */
  isRecurringRenewal?: boolean
  autopayRequested?: boolean
  /** Детали (intent доп. слота и т.п.) */
  serviceDetails?: OrderServiceDetails
}

export interface OrderFixPack extends OrderBase {
  orderType: "fix_pack"
  userEmail: string
  telegram?: string
  tracksCount: number
  totalAmount: string
  userId?: string
}

export interface OrderTracksTopup extends OrderBase {
  orderType: "tracks_topup"
  userId: string
  tracksCount: number
  totalAmount: string
}

export interface OrderWalletTopup extends OrderBase {
  orderType: "wallet_topup"
  userId: string
  totalAmount: string
}

/** Покупка кредитов скачивания онлайн-мастеринга в Tools (tracksCount = число кредитов). */
export interface OrderToolsMasteringDownload extends OrderBase {
  orderType: "tools_mastering_download"
  userId: string
  tracksCount: number
  totalAmount: string
  serviceDetails?: OrderServiceDetails
}

/** Покупка кредитов скачивания сниппета в Tools (tracksCount = число кредитов). */
export interface OrderToolsStoryVideoDownload extends OrderBase {
  orderType: "tools_story_video_download"
  userId: string
  tracksCount: number
  totalAmount: string
  serviceDetails?: OrderServiceDetails
}

/** Покупка кредитов скачивания Slowed / Reverb / Nightcore (tracksCount = число кредитов). */
export interface OrderToolsSlowedReverbDownload extends OrderBase {
  orderType: "tools_slowed_reverb_download"
  userId: string
  tracksCount: number
  totalAmount: string
  serviceDetails?: OrderServiceDetails
}

/** Активация standalone-смартлинка в Tools (releaseId = smartlink id). */
export interface OrderToolsSmartlink extends OrderBase {
  orderType: "tools_smartlink"
  userId: string
  totalAmount: string
  releaseId: string
  serviceDetails?: OrderServiceDetails
}

/** Контакты для связи хранятся в user_email / telegram колонках БД */
export interface OrderAiMastering extends OrderBase {
  orderType: "ai_mastering"
  userId: string
  tracksCount: number
  totalAmount: string
  contactEmail?: string
  contactTelegram?: string
  serviceDetails?: OrderServiceDetails
}

/** Контакты и детали заказа вертикальных видео */
export interface OrderVerticalVideo extends OrderBase {
  orderType: "vertical_video"
  userId: string
  tracksCount: number
  totalAmount: string
  contactEmail?: string
  contactTelegram?: string
  serviceDetails?: OrderServiceDetails
}

/** Обложка для трека: фиксированная цена, контакты как у вертикальных видео */
export interface OrderTrackCover extends OrderBase {
  orderType: "track_cover"
  userId: string
  tracksCount: number
  totalAmount: string
  contactEmail?: string
  contactTelegram?: string
  serviceDetails?: OrderServiceDetails
}

export interface OrderPromotionService extends OrderBase {
  orderType:
    | "ai_cover"
    | "yandex_videoshot"
    | "yandex_videoshot_creation"
    | "yandex_videoavatar"
    | "spotify_videoshot"
    | "business_music"
    | "music_video"
    | "lyrics_sync"
  userId: string
  tracksCount: number
  totalAmount: string
  contactEmail?: string
  contactTelegram?: string
  serviceDetails?: OrderServiceDetails
}

export interface UploadAddonBundleItem {
  type:
    | "track_cover"
    | "vertical_video"
    | "ai_mastering"
    | "yandex_videoshot"
    | "yandex_videoshot_creation"
    | "yandex_videoavatar"
    | "spotify_videoshot"
    | "lyrics_sync"
  quantity: number
}

export interface OrderUploadAddonBundle extends OrderBase {
  orderType: "upload_addon_bundle"
  userId: string
  totalAmount: string
  draftId?: string
  releaseId?: string
  tracksCount: number
  uploadAddonBundlePayloadJson?: string
}

export type Order =
  | OrderSubscription
  | OrderFixPack
  | OrderTracksTopup
  | OrderWalletTopup
  | OrderToolsMasteringDownload
  | OrderToolsStoryVideoDownload
  | OrderToolsSlowedReverbDownload
  | OrderToolsSmartlink
  | OrderAiMastering
  | OrderVerticalVideo
  | OrderTrackCover
  | OrderPromotionService
  | OrderUploadAddonBundle

export type CreateOrderInput =
  | Omit<OrderSubscription, "id" | "status" | "createdAt">
  | Omit<OrderFixPack, "id" | "status" | "createdAt">
  | Omit<OrderTracksTopup, "id" | "status" | "createdAt">
  | Omit<OrderWalletTopup, "id" | "status" | "createdAt">
  | Omit<OrderToolsMasteringDownload, "id" | "status" | "createdAt">
  | Omit<OrderToolsStoryVideoDownload, "id" | "status" | "createdAt">
  | Omit<OrderToolsSlowedReverbDownload, "id" | "status" | "createdAt">
  | Omit<OrderToolsSmartlink, "id" | "status" | "createdAt">
  | Omit<OrderAiMastering, "id" | "status" | "createdAt">
  | Omit<OrderVerticalVideo, "id" | "status" | "createdAt">
  | Omit<OrderTrackCover, "id" | "status" | "createdAt">
  | Omit<OrderPromotionService, "id" | "status" | "createdAt">
  | Omit<OrderUploadAddonBundle, "id" | "status" | "createdAt">

interface OrderRow {
  id: string
  order_type: string
  status: string
  payment_id: string | null
  created_at: string | Date
  paid_at: string | Date | null
  user_email: string | null
  telegram: string | null
  plan_id: string | null
  period: string | null
  periods_count: number | null
  total_amount: string
  user_id: string | null
  tracks_count: number | null
  is_recurring_renewal: boolean | null
  draft_id: string | null
  release_id: string | null
  upload_addon_bundle_payload_json: string | null
  service_details_json: string | null
}

function rowToOrder(row: OrderRow): Order {
  const base: OrderBase = {
    id: row.id,
    status: row.status as OrderStatus,
    paymentId: row.payment_id ?? undefined,
    draftId: row.draft_id ?? undefined,
    releaseId: row.release_id ?? undefined,
    createdAt: normalizePgTimestamptz(row.created_at),
    paidAt: normalizePgTimestamptz(row.paid_at) || undefined,
  }
  if (row.order_type === "upload_addon_bundle") {
    return {
      ...base,
      orderType: "upload_addon_bundle",
      userId: row.user_id ?? "",
      totalAmount: row.total_amount,
      draftId: row.draft_id ?? undefined,
      releaseId: row.release_id ?? undefined,
      tracksCount: row.tracks_count ?? 0,
      uploadAddonBundlePayloadJson: row.upload_addon_bundle_payload_json ?? undefined,
    }
  }
  if (row.order_type === "fix_pack") {
    return {
      ...base,
      orderType: "fix_pack",
      userEmail: row.user_email ?? "",
      telegram: row.telegram ?? undefined,
      tracksCount: row.tracks_count ?? 0,
      totalAmount: row.total_amount,
      userId: row.user_id ?? undefined,
    }
  }
  if (row.order_type === "tracks_topup") {
    return {
      ...base,
      orderType: "tracks_topup",
      userId: row.user_id ?? "",
      tracksCount: row.tracks_count ?? 0,
      totalAmount: row.total_amount,
    }
  }
  if (row.order_type === "wallet_topup") {
    return {
      ...base,
      orderType: "wallet_topup",
      userId: row.user_id ?? "",
      totalAmount: row.total_amount,
    }
  }
  if (row.order_type === "tools_mastering_download") {
    return {
      ...base,
      orderType: "tools_mastering_download",
      userId: row.user_id ?? "",
      tracksCount: row.tracks_count ?? 0,
      totalAmount: row.total_amount,
      serviceDetails: parseServiceDetails(row.service_details_json) ?? undefined,
    }
  }
  if (row.order_type === "tools_story_video_download") {
    return {
      ...base,
      orderType: "tools_story_video_download",
      userId: row.user_id ?? "",
      tracksCount: row.tracks_count ?? 0,
      totalAmount: row.total_amount,
      serviceDetails: parseServiceDetails(row.service_details_json) ?? undefined,
    }
  }
  if (row.order_type === "tools_slowed_reverb_download") {
    return {
      ...base,
      orderType: "tools_slowed_reverb_download",
      userId: row.user_id ?? "",
      tracksCount: row.tracks_count ?? 0,
      totalAmount: row.total_amount,
      serviceDetails: parseServiceDetails(row.service_details_json) ?? undefined,
    }
  }
  if (row.order_type === "tools_smartlink") {
    return {
      ...base,
      orderType: "tools_smartlink",
      userId: row.user_id ?? "",
      totalAmount: row.total_amount,
      releaseId: row.release_id ?? "",
      serviceDetails: parseServiceDetails(row.service_details_json) ?? undefined,
    }
  }
  if (row.order_type === "ai_mastering") {
    return {
      ...base,
      orderType: "ai_mastering",
      userId: row.user_id ?? "",
      tracksCount: row.tracks_count ?? 0,
      totalAmount: row.total_amount,
      contactEmail: row.user_email ?? undefined,
      contactTelegram: row.telegram ?? undefined,
      serviceDetails: parseServiceDetails(row.service_details_json) ?? undefined,
    }
  }
  if (row.order_type === "vertical_video") {
    return {
      ...base,
      orderType: "vertical_video",
      userId: row.user_id ?? "",
      tracksCount: row.tracks_count ?? 0,
      totalAmount: row.total_amount,
      contactEmail: row.user_email ?? undefined,
      contactTelegram: row.telegram ?? undefined,
      serviceDetails: parseServiceDetails(row.service_details_json) ?? undefined,
    }
  }
  if (row.order_type === "track_cover") {
    return {
      ...base,
      orderType: "track_cover",
      userId: row.user_id ?? "",
      tracksCount: row.tracks_count ?? 0,
      totalAmount: row.total_amount,
      contactEmail: row.user_email ?? undefined,
      contactTelegram: row.telegram ?? undefined,
      serviceDetails: parseServiceDetails(row.service_details_json) ?? undefined,
    }
  }
  if (
    row.order_type === "ai_cover" ||
    row.order_type === "yandex_videoshot" ||
    row.order_type === "yandex_videoshot_creation" ||
    row.order_type === "yandex_videoavatar" ||
    row.order_type === "spotify_videoshot" ||
    row.order_type === "business_music" ||
    row.order_type === "music_video" ||
    row.order_type === "lyrics_sync"
  ) {
    return {
      ...base,
      orderType: row.order_type,
      userId: row.user_id ?? "",
      tracksCount: row.tracks_count ?? 0,
      totalAmount: row.total_amount,
      contactEmail: row.user_email ?? undefined,
      contactTelegram: row.telegram ?? undefined,
      serviceDetails: parseServiceDetails(row.service_details_json) ?? undefined,
    } as OrderPromotionService
  }
  return {
    ...base,
    orderType: "subscription",
    userEmail: row.user_email ?? "",
    telegram: row.telegram ?? undefined,
    planId: row.plan_id ?? "",
    period: row.period ?? "",
    periodsCount: row.periods_count ?? 0,
    totalAmount: row.total_amount,
    userId: row.user_id ?? undefined,
    isRecurringRenewal: row.is_recurring_renewal === true,
    serviceDetails: parseServiceDetails(row.service_details_json) ?? undefined,
  }
}

export async function createOrder(order: CreateOrderInput): Promise<Order> {
  const id = crypto.randomUUID()
  const createdAt = new Date().toISOString()
  const orderType = order.orderType
  const totalAmount = order.totalAmount

  if (orderType === "upload_addon_bundle") {
    const o = order as Omit<OrderUploadAddonBundle, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count, draft_id, release_id, upload_addon_bundle_payload_json)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "upload_addon_bundle",
        null,
        createdAt,
        null,
        null,
        null,
        null,
        null,
        null,
        totalAmount,
        o.userId,
        o.tracksCount,
        o.draftId ?? null,
        o.releaseId ?? null,
        o.uploadAddonBundlePayloadJson ?? null,
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (orderType === "subscription") {
    const o = order as Omit<OrderSubscription, "id" | "status" | "createdAt">
    if (o.isRecurringRenewal) throw new Error("Для автопродления требуется резервирование периода")
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count, is_recurring_renewal, service_details_json, autopay_requested)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "subscription",
        null,
        createdAt,
        null,
        o.userEmail,
        o.telegram ?? null,
        o.planId,
        o.period,
        o.periodsCount,
        totalAmount,
        o.userId ?? null,
        null,
        false,
        stringifyServiceDetails(o.serviceDetails),
        o.autopayRequested === true && o.serviceDetails?.subscriptionPurchaseIntent !== "extra_slot",
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (orderType === "fix_pack") {
    const o = order as Omit<OrderFixPack, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "fix_pack",
        null,
        createdAt,
        null,
        o.userEmail,
        o.telegram ?? null,
        "fix",
        null,
        null,
        totalAmount,
        o.userId ?? null,
        o.tracksCount,
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (orderType === "tracks_topup") {
    const o = order as Omit<OrderTracksTopup, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "tracks_topup",
        null,
        createdAt,
        null,
        null,
        null,
        null,
        null,
        null,
        totalAmount,
        o.userId,
        o.tracksCount,
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (orderType === "wallet_topup") {
    const o = order as Omit<OrderWalletTopup, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "wallet_topup",
        null,
        createdAt,
        null,
        null,
        null,
        null,
        null,
        null,
        totalAmount,
        o.userId,
        null,
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (orderType === "tools_mastering_download") {
    const o = order as Omit<OrderToolsMasteringDownload, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count, service_details_json)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "tools_mastering_download",
        null,
        createdAt,
        null,
        null,
        null,
        null,
        null,
        null,
        totalAmount,
        o.userId,
        o.tracksCount,
        stringifyServiceDetails(o.serviceDetails) ?? null,
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (orderType === "tools_story_video_download") {
    const o = order as Omit<OrderToolsStoryVideoDownload, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count, service_details_json)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "tools_story_video_download",
        null,
        createdAt,
        null,
        null,
        null,
        null,
        null,
        null,
        totalAmount,
        o.userId,
        o.tracksCount,
        stringifyServiceDetails(o.serviceDetails) ?? null,
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (orderType === "tools_slowed_reverb_download") {
    const o = order as Omit<OrderToolsSlowedReverbDownload, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count, service_details_json)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "tools_slowed_reverb_download",
        null,
        createdAt,
        null,
        null,
        null,
        null,
        null,
        null,
        totalAmount,
        o.userId,
        o.tracksCount,
        stringifyServiceDetails(o.serviceDetails) ?? null,
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (orderType === "tools_smartlink") {
    const o = order as Omit<OrderToolsSmartlink, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count, release_id, service_details_json)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "tools_smartlink",
        null,
        createdAt,
        null,
        null,
        null,
        null,
        null,
        null,
        totalAmount,
        o.userId,
        null,
        o.releaseId,
        stringifyServiceDetails(o.serviceDetails) ?? null,
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (orderType === "vertical_video") {
    const o = order as Omit<OrderVerticalVideo, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count, service_details_json)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "vertical_video",
        null,
        createdAt,
        null,
        o.contactEmail?.trim() || null,
        o.contactTelegram?.trim() || null,
        null,
        null,
        null,
        totalAmount,
        o.userId,
        o.tracksCount,
        stringifyServiceDetails(o.serviceDetails),
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (orderType === "track_cover") {
    const o = order as Omit<OrderTrackCover, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count, service_details_json)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        "track_cover",
        null,
        createdAt,
        null,
        o.contactEmail?.trim() || null,
        o.contactTelegram?.trim() || null,
        null,
        null,
        null,
        totalAmount,
        o.userId,
        o.tracksCount,
        stringifyServiceDetails(o.serviceDetails),
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  if (
    orderType === "ai_cover" ||
    orderType === "yandex_videoshot" ||
    orderType === "yandex_videoshot_creation" ||
    orderType === "yandex_videoavatar" ||
    orderType === "spotify_videoshot" ||
    orderType === "business_music" ||
    orderType === "music_video" ||
    orderType === "lyrics_sync"
  ) {
    const o = order as Omit<OrderPromotionService, "id" | "status" | "createdAt">
    await execute(
      `
      INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count, service_details_json)
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        orderType,
        null,
        createdAt,
        null,
        o.contactEmail?.trim() || null,
        o.contactTelegram?.trim() || null,
        null,
        null,
        null,
        totalAmount,
        o.userId,
        o.tracksCount,
        stringifyServiceDetails(o.serviceDetails),
      ]
    )
    return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
  }
  const o = order as Omit<OrderAiMastering, "id" | "status" | "createdAt">
  await execute(
    `
    INSERT INTO orders (id, order_type, status, payment_id, created_at, paid_at, user_email, telegram, plan_id, period, periods_count, total_amount, user_id, tracks_count, service_details_json)
    VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    [
      id,
      "ai_mastering",
      null,
      createdAt,
      null,
      o.contactEmail?.trim() || null,
      o.contactTelegram?.trim() || null,
      null,
      null,
      null,
      totalAmount,
      o.userId,
      o.tracksCount,
      stringifyServiceDetails(o.serviceDetails),
    ]
  )
  return rowToOrder((await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])) as OrderRow)
}

export async function getOrderById(id: string): Promise<Order | null> {
  const row = await queryOne<OrderRow>("SELECT * FROM orders WHERE id = ?", [id])
  return row ? rowToOrder(row) : null
}

export async function getOrderByPaymentId(paymentId: string): Promise<Order | null> {
  const row = await queryOne<OrderRow>("SELECT * FROM orders WHERE payment_id = ?", [paymentId])
  return row ? rowToOrder(row) : null
}

export async function updateOrderStatus(
  id: string,
  status: OrderStatus,
  updates?: { paymentId?: string; paidAt?: string; userId?: string }
): Promise<Order | null> {
  const order = await getOrderById(id)
  if (!order) return null

  const setClauses: string[] = ["status = ?"]
  const params: (string | null)[] = [status]

  if (updates?.paymentId !== undefined) {
    setClauses.push("payment_id = ?")
    params.push(updates.paymentId)
  }
  if (updates?.paidAt !== undefined) {
    setClauses.push("paid_at = ?")
    params.push(updates.paidAt)
  }
  if (updates?.userId !== undefined && (order.orderType === "subscription" || order.orderType === "fix_pack")) {
    setClauses.push("user_id = ?")
    params.push(updates.userId)
  }

  params.push(id)
  // Запоздалый Init/Charge или отказ не должны отменять уже подтверждённую оплату.
  const guard = status === "pending" ? " AND status = 'pending'" : " AND status <> 'paid'"
  await execute(`UPDATE orders SET ${setClauses.join(", ")} WHERE id = ?${guard}`, params)

  return getOrderById(id)
}

export async function getPaidOrdersByEmail(email: string): Promise<Order[]> {
  const rows = await query<OrderRow>(
    "SELECT * FROM orders WHERE status = 'paid' AND order_type = 'subscription' AND LOWER(user_email) = LOWER(?)",
    [email]
  )
  return rows.map(rowToOrder)
}

export async function getPaidFixPackOrdersByEmail(email: string): Promise<OrderFixPack[]> {
  const rows = await query<OrderRow>(
    `SELECT * FROM orders WHERE status = 'paid' AND order_type = 'fix_pack'
       AND user_id IS NULL
       AND (fix_fulfillment_state IS NULL OR fix_fulfillment_state = 'pending_registration')
       AND LOWER(user_email) = LOWER(?) ORDER BY paid_at ASC, created_at ASC`,
    [email]
  )
  return rows.map((row) => rowToOrder(row) as OrderFixPack)
}

export function isPaidFixPackOrder(order: Order): order is OrderFixPack {
  return order.orderType === "fix_pack" && order.status === "paid"
}

/**
 * Один заказ на московскую дату действующего графика. Не снимаем резерв по
 * таймауту, отказу или смене суток. Нужна явная сверка до следующей попытки.
 */
export async function claimRecurringSubscriptionOrder(params: {
  userId: string
  userEmail: string
  planId: string
  period: "month" | "year"
  periodsCount: number
  totalAmount: string
  dueAt: string
  rebillId: string
}): Promise<string | null> {
  const day = formatMoscowDateString(new Date(params.dueAt))
  return withTransaction(async (client) => {
    const [active] = await clientQuery<{ telegram: string | null }>(
      client,
      `SELECT telegram FROM cabinet_users
       WHERE id = ? AND LOWER(email) = LOWER(?) AND autopay_enabled AND NOT is_disabled
         AND tbank_rebill_id = ? AND TRIM(tbank_rebill_id) <> ''
         AND autopay_plan_id = ? AND autopay_period = ? AND autopay_periods_count = ?
         AND (autopay_next_charge_at AT TIME ZONE 'Europe/Moscow')::date = ?::date
         AND ?::date <= (NOW() AT TIME ZONE 'Europe/Moscow')::date
       FOR UPDATE`,
      [
        params.userId, params.userEmail, params.rebillId, params.planId, params.period,
        params.periodsCount, day, day,
      ]
    )
    if (!active) return null

    // Старые pending, включая вчерашние, и попытки с даты списания
    // не считаем безопасным основанием для повторного запроса в банк.
    const [previous] = await clientQuery<{ id: string }>(
      client,
      `SELECT id FROM orders WHERE order_type = 'subscription' AND is_recurring_renewal
         AND (user_id = ? OR LOWER(user_email) = LOWER(?))
         AND (status = 'pending' OR renewal_due_day = ?::date OR
              (renewal_due_day IS NULL AND (created_at AT TIME ZONE 'Europe/Moscow')::date >= ?::date))
       LIMIT 1`,
      [params.userId, params.userEmail, day, day]
    )
    if (previous) return null
    const [row] = await clientQuery<{ id: string }>(
      client,
      `INSERT INTO orders (
         id, order_type, status, created_at, user_email, telegram, plan_id, period,
         periods_count, total_amount, user_id, is_recurring_renewal, renewal_due_day
       ) VALUES (?, 'subscription', 'pending', NOW(), ?, ?, ?, ?, ?, ?, ?, TRUE, ?::date)
       ON CONFLICT (user_id, renewal_due_day) WHERE renewal_due_day IS NOT NULL DO NOTHING
       RETURNING id`,
      [
        crypto.randomUUID(), params.userEmail, active.telegram, params.planId, params.period,
        params.periodsCount, params.totalAmount, params.userId, day,
      ]
    )
    return row?.id ?? null
  })
}

/** `prices` - актуальные цены из админки; без них - дефолты из кода. */
export function calculateUploadAddonBundleAmount(
  items: UploadAddonBundleItem[],
  prices?: Partial<
    Record<
      | "track_cover"
      | "ai_mastering"
      | "yandex_videoshot"
      | "yandex_videoshot_creation"
      | "yandex_videoavatar"
      | "spotify_videoshot"
      | "lyrics_sync",
      number
    >
  >
): { totalRub: number; aiMasteringTracksCount: number } {
  const trackCover = prices?.track_cover ?? TRACK_COVER_PRICE_RUB
  const aiMastering = prices?.ai_mastering ?? AI_MASTERING_PRICE_RUB
  const yandexVideoshot = prices?.yandex_videoshot ?? YANDEX_VIDEOSHOT_PRICE_RUB
  const yandexVideoshotCreation =
    prices?.yandex_videoshot_creation ?? YANDEX_VIDEOSHOT_CREATION_PRICE_RUB
  const yandexVideoavatar = prices?.yandex_videoavatar ?? YANDEX_VIDEOAVATAR_PRICE_RUB
  const spotifyVideoshot = prices?.spotify_videoshot ?? SPOTIFY_VIDEOSHOT_PRICE_RUB
  const lyricsSync = prices?.lyrics_sync ?? LYRICS_SYNC_PRICE_RUB

  let totalRub = 0
  let aiMasteringTracksCount = 0
  for (const item of items) {
    if (!item || item.quantity <= 0) continue
    if (item.type === "track_cover") {
      totalRub += trackCover
      continue
    }
    if (item.type === "vertical_video") {
      totalRub += getVerticalVideoUnitPrice(item.quantity) * item.quantity
      continue
    }
    if (item.type === "ai_mastering") {
      const bounded = Math.min(item.quantity, MAX_AI_MASTERING_TRACKS)
      aiMasteringTracksCount += bounded
      totalRub += aiMastering * bounded
      continue
    }
    if (item.type === "yandex_videoshot") {
      totalRub += yandexVideoshot * item.quantity
      continue
    }
    if (item.type === "yandex_videoshot_creation") {
      totalRub += yandexVideoshotCreation * item.quantity
      continue
    }
    if (item.type === "yandex_videoavatar") {
      totalRub += yandexVideoavatar * item.quantity
      continue
    }
    if (item.type === "spotify_videoshot") {
      totalRub += spotifyVideoshot * item.quantity
      continue
    }
    if (item.type === "lyrics_sync") {
      totalRub += lyricsSync * item.quantity
    }
  }
  return { totalRub, aiMasteringTracksCount }
}
