import type { PoolClient } from "pg"
import type { CabinetUser } from "./cabinet-users"
import { listCabinetArtistSubscriptionsByUserId } from "./cabinet-artist-subscriptions"
import { clientQuery, query } from "./database"
import { getTrackLimit } from "./subscription-plans"
import { countTracksForArtist, filterActiveArtistSlots, getEffectiveTrackLimitForArtist } from "./subscription-track-limits"

export type TrackLimitFailure = {
  ok: false
  status: 403
  code: "TRACK_LIMIT_EXCEEDED"
  error: string
  upgradePlan: "medium" | "pro"
  multipleArtistSlots: boolean
}

type Submission = {
  artistName: string
  tracksToAdd: number
  /** Только проверенные на сервере ID треков, которые заменяет эта отправка. */
  excludeTrackIds?: string[]
}

/**
 * Проверяет количество, не занимает слот. Право на имя проверяет кабинет отдельно.
 * При фактической отправке вызывается после FOR UPDATE владельца в транзакции записи треков.
 */
export async function checkSubscriptionTrackLimit(
  user: Pick<CabinetUser, "id" | "email" | "subscriptionName">,
  { artistName, tracksToAdd, excludeTrackIds = [] }: Submission,
  client?: PoolClient,
): Promise<TrackLimitFailure | null> {
  if (user.subscriptionName === "Fix" || tracksToAdd === 0) return null
  const slots = await listCabinetArtistSubscriptionsByUserId(user.id, client)
  const active = filterActiveArtistSlots(slots)
  const limit = getEffectiveTrackLimitForArtist(user, artistName, active)
  // Нулевой лимит означает отсутствие слота. Это отдельная ошибка политики артистов.
  if (limit === null || limit === 0) return null

  type Row = { artistName: string; status: string }
  const sql = `SELECT artist_name AS "artistName", status FROM tracks
               WHERE LOWER(user_id) = LOWER(?) AND id <> ALL(?::text[])`
  const params = [user.email, excludeTrackIds]
  const existing = client ? await clientQuery<Row>(client, sql, params) : await query<Row>(sql, params)
  const count = countTracksForArtist(existing, artistName) + tracksToAdd
  if (count <= limit) return null

  const mediumLimit = getTrackLimit("Medium")!
  return {
    ok: false,
    status: 403,
    code: "TRACK_LIMIT_EXCEEDED",
    error: `Превышен лимит действующих треков для артиста «${artistName.trim()}».`,
    upgradePlan: count <= mediumLimit ? "medium" : "pro",
    multipleArtistSlots: slots.length > 1,
  }
}
