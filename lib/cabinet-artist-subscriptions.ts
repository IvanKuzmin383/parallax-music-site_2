import crypto from "crypto"
import { addMonths, format } from "date-fns"
import { isArtistSubscriptionSlotActive as isSlotActive } from "./cabinet-upload-subscription-client"
import { formatMoscowDateString, moscowCalendarDayStart } from "./moscow-time"
import type { CabinetUser } from "./cabinet-users"
import type { PoolClient } from "pg"
import { clientQuery, query, queryOne, execute, normalizePgTimestamptz } from "./database"

export type CabinetArtistSubscription = {
  id: string
  userId: string
  artistName: string | null
  subscriptionName: string
  subscriptionExpiresAt: string | null
  subscriptionTrackLimit: number | null
  createdAt: string
  updatedAt: string
}

type CabinetArtistSubscriptionRow = {
  id: string
  user_id: string
  artist_name: string | null
  subscription_name: string
  subscription_expires_at: string | null
  subscription_track_limit: number | null
  created_at: string
  updated_at: string
}

function rowToModel(row: CabinetArtistSubscriptionRow): CabinetArtistSubscription {
  return {
    id: row.id,
    userId: row.user_id,
    artistName: row.artist_name,
    subscriptionName: row.subscription_name,
    subscriptionExpiresAt: normalizePgTimestamptz(row.subscription_expires_at) || null,
    subscriptionTrackLimit: row.subscription_track_limit,
    createdAt: normalizePgTimestamptz(row.created_at),
    updatedAt: normalizePgTimestamptz(row.updated_at),
  }
}

export async function createCabinetArtistSubscriptionSlot(params: {
  userId: string
  subscriptionName: string
  subscriptionExpiresAt: string | null
  subscriptionTrackLimit?: number | null
  artistName?: string | null
}, client?: PoolClient): Promise<CabinetArtistSubscription> {
  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  const row = await queryOne<CabinetArtistSubscriptionRow>(
    `INSERT INTO cabinet_user_artist_subscriptions
      (id, user_id, artist_name, subscription_name, subscription_expires_at, subscription_track_limit, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    [
      id,
      params.userId,
      params.artistName?.trim() || null,
      params.subscriptionName,
      params.subscriptionExpiresAt ?? null,
      params.subscriptionTrackLimit ?? null,
      now,
      now,
    ],
    client
  )
  return rowToModel(row!)
}

export async function listCabinetArtistSubscriptionsByUserId(
  userId: string,
  lockIn?: PoolClient
): Promise<CabinetArtistSubscription[]> {
  const sql = "SELECT * FROM cabinet_user_artist_subscriptions WHERE user_id = ? ORDER BY created_at, id"
  const rows = lockIn
    ? await clientQuery<CabinetArtistSubscriptionRow>(lockIn, sql + " FOR UPDATE", [userId])
    : await query<CabinetArtistSubscriptionRow>(sql, [userId])
  return rows.map(rowToModel)
}

export async function listActiveCabinetArtistSubscriptionsByUserId(
  userId: string,
  lockIn?: PoolClient
): Promise<CabinetArtistSubscription[]> {
  const all = await listCabinetArtistSubscriptionsByUserId(userId, lockIn)
  return all.filter((s) => isSlotActive(s.subscriptionExpiresAt))
}

/** Вызывается после блокировки слотов пользователя в той же транзакции. */
export async function claimArtistForActiveSlot(
  client: PoolClient,
  slot: CabinetArtistSubscription,
  artistName: string
): Promise<boolean> {
  if (!artistName.trim() || !isSlotActive(slot.subscriptionExpiresAt)) return false
  const rows = await clientQuery(client,
    `UPDATE cabinet_user_artist_subscriptions
     SET artist_name = ?, updated_at = NOW()
     WHERE id = ? AND user_id = ? AND COALESCE(TRIM(artist_name), '') = ''
     RETURNING id`,
    [artistName.trim(), slot.id, slot.userId]
  )
  return rows.length === 1
}

export async function updateCabinetArtistSubscriptionSlot(
  id: string,
  params: {
    artistName?: string | null
    subscriptionName?: string
    subscriptionExpiresAt?: string | null
    subscriptionTrackLimit?: number | null
  },
  client?: PoolClient
): Promise<CabinetArtistSubscription | null> {
  const existing = await queryOne<CabinetArtistSubscriptionRow>(
    "SELECT * FROM cabinet_user_artist_subscriptions WHERE id = ?",
    [id], client
  )
  if (!existing) return null

  const nextArtistName =
    params.artistName !== undefined ? (params.artistName?.trim() || null) : existing.artist_name
  const nextSubscriptionName = params.subscriptionName ?? existing.subscription_name
  const nextExpiresAt =
    params.subscriptionExpiresAt !== undefined ? (params.subscriptionExpiresAt ?? null) : existing.subscription_expires_at
  const nextTrackLimit =
    params.subscriptionTrackLimit !== undefined ? (params.subscriptionTrackLimit ?? null) : existing.subscription_track_limit

  const row = await queryOne<CabinetArtistSubscriptionRow>(
    `UPDATE cabinet_user_artist_subscriptions
     SET artist_name = ?, subscription_name = ?, subscription_expires_at = ?, subscription_track_limit = ?, updated_at = ?
     WHERE id = ? RETURNING *`,
    [nextArtistName, nextSubscriptionName, nextExpiresAt, nextTrackLimit, new Date().toISOString(), id], client
  )
  return row ? rowToModel(row) : null
}

export async function deleteCabinetArtistSubscriptionSlot(id: string): Promise<boolean> {
  const changes = await execute("DELETE FROM cabinet_user_artist_subscriptions WHERE id = ?", [id])
  return changes > 0
}

/**
 * В старых кабинетах профиль мог хранить самую позднюю дату среди слотов.
 * Для действующего графика нужна единственная пара тариф + точное время.
 * Без графика основной слот определяем по порядку создания, пока нет сохранённого id.
 */
export function getPrimaryArtistSlot(
  user: Pick<CabinetUser, "primaryArtistSlotId" | "subscriptionName" | "autopayEnabled" | "autopayNextChargeAt">,
  slots: CabinetArtistSubscription[]
): CabinetArtistSubscription | undefined {
  if (user.primaryArtistSlotId) return slots.find(s => s.id === user.primaryArtistSlotId)
  const samePlan = slots.filter(s => s.subscriptionName === user.subscriptionName)
  if (!user.autopayEnabled) return samePlan[0] ?? slots[0]
  if (!user.autopayNextChargeAt) return undefined
  const due = new Date(user.autopayNextChargeAt).getTime()
  const matching = samePlan.filter(s =>
    s.subscriptionExpiresAt && new Date(s.subscriptionExpiresAt).getTime() === due
  )
  return matching.length === 1 ? matching[0] : undefined
}

/** Месяцы прибавляем к московскому числу за один шаг, сохраняя время списания. */
export function artistSubscriptionEnd(paidAt: Date, months: number, previousEnd?: string | null): string {
  const base = previousEnd && isSlotActive(previousEnd, paidAt) ? new Date(previousEnd) : paidAt
  const day = new Date(formatMoscowDateString(base) + "T12:00:00")
  const endDay = format(addMonths(day, months), "yyyy-MM-dd")
  const timeOfDay = base.getTime() - moscowCalendarDayStart(base).getTime()
  return new Date(Date.parse(endDay + "T00:00:00+03:00") + timeOfDay).toISOString()
}

/** Выдача после блокировки владельца и его слотов. Имя уже занятого слота не меняем. */
export async function applyPaidSubscriptionToArtistSlots(params: {
  userId: string
  slot: CabinetArtistSubscription | null
  subscriptionName: string
  subscriptionExpiresAt: string
  subscriptionTrackLimit?: number | null
  artistName?: string | null
}, client: PoolClient): Promise<CabinetArtistSubscription> {
  if (!params.slot) return createCabinetArtistSubscriptionSlot(params, client)
  const row = await queryOne<CabinetArtistSubscriptionRow>(
    `UPDATE cabinet_user_artist_subscriptions
     SET subscription_name = ?, subscription_expires_at = ?, updated_at = NOW()
     WHERE id = ? AND user_id = ? RETURNING *`,
    [params.subscriptionName, params.subscriptionExpiresAt, params.slot.id, params.userId], client
  )
  if (!row) throw new Error("Слот артиста недоступен для продления")
  return rowToModel(row)
}
