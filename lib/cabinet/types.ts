import type { CabinetArtistSubscription } from "../cabinet-artist-subscriptions"

export type OrderDisplayStatus =
  | "draft"
  | "awaiting_payment"
  | "paid"
  | "in_progress"
  | "review"
  | "completed"
  | "cancelled"
  | "rejected"

export type OrderCategory = "music" | "promotion" | "design" | "ai" | "protect" | "other"

export interface OrderView {
  id: string
  serviceName: string
  category: OrderCategory
  createdAt: string
  amount: number
  status: OrderDisplayStatus
  description?: string
  /** Трек / релиз, к которому относится заказ. */
  trackName?: string
  artistName?: string
  /** Состав доп. услуг (для upload_addon_bundle и подобных). */
  addonLines?: string[]
  isMock?: boolean
  /** Мгновенный результат инструмента (например WAV онлайн-мастеринга). */
  kind?: "service" | "mastering_file"
  /** Повторное скачивание результата. */
  downloadHref?: string
  /** До какой даты файл лежит на сервере. */
  expiresAt?: string
}

export type TransactionType =
  | "topup"
  | "service_payment"
  | "royalty_credit"
  | "royalty_to_wallet"
  | "withdrawal"
  | "referral_bonus"
  | "refund"

export interface TransactionView {
  id: string
  date: string
  type: TransactionType
  amount: number
  status: "completed" | "pending" | "failed"
  description: string
}

export interface ReferralView {
  id: string
  userName: string
  registeredAt: string
  ordersTotal: number
  bonus: number
  status: "active" | "pending" | "inactive"
}

export type TicketStatus = "open" | "pending" | "answered" | "closed"

export interface TicketView {
  id: string
  subject: string
  category: string
  createdAt: string
  updatedAt: string
  status: TicketStatus
  messages?: TicketMessageView[]
}

export interface TicketMessageView {
  id: string
  author: "user" | "support"
  text: string
  createdAt: string
}

export interface DashboardStats {
  balance: number
  activeOrders: number
  releasesInProgress: number
  availableRoyalties: number
}

export interface ReleaseView {
  id: string
  coverUrl?: string
  title: string
  artist: string
  upc?: string
  status: string
  releaseDate?: string
  platforms?: string[]
  kind: "track" | "album" | "draft"
  /** Фактический формат релиза (сингл / альбом). */
  format?: "single" | "album"
  trackCount?: number
  /** Треки внутри релиза (для альбома - список на карточке). */
  tracks?: Array<{ id: string; name: string }>
  wizardStep?: number
  releaseStatus?: string
  /** Комментарий модерации (доработка / отклонение), если есть. */
  moderationNote?: string | null
  /** AI-анализ релиза (если заполнен в админке). */
  aiAnalysisText?: string | null
  /** Публичный slug смартлинка (с трека релиза). */
  smartlinkSlug?: string | null
  /** Промо: страница открыта до статуса "выпущен". */
  smartlinkPublic?: boolean
  /** Slug страницы, которую можно открыть без авторизации. */
  publicSmartlinkSlug?: string
}

export type CabinetKycStatusView = "unverified" | "pending" | "verified" | "rejected"

export interface CabinetUserView {
  email: string
  profileCompleteForUpload?: boolean
  canUploadRelease?: boolean
  uploadBlockReason?: string | null
  displayName?: string
  streamingBalance: number
  walletBalance: number
  subscriptionName?: string
  subscriptionExpiresAt?: string
  primaryArtistSlotId?: string
  artistSubscriptions?: Pick<CabinetArtistSubscription, "id" | "artistName" | "subscriptionName" | "subscriptionExpiresAt">[]
  kycStatus?: CabinetKycStatusView
  kycRejectionReason?: string | null
}
