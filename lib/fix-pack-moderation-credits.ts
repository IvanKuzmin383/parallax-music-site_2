import type { PoolClient } from "pg"
import type { CabinetUser } from "@/lib/cabinet-users"
import { clientExecute } from "@/lib/database"
import { shouldDeductFixPackCreditsOnUpload } from "@/lib/fix-pricing-legacy"
import type { Track } from "@/lib/tracks"

type FixAccount = Pick<CabinetUser, "id" | "subscriptionName" | "createdAt">

export function countTracksNeedingFixPackCharge(
  tracks: Pick<Track, "fixPackCreditsCharged">[]
): number {
  return tracks.filter((t) => !t.fixPackCreditsCharged).length
}

/** Вызывается под блокировкой владельца и треков. Отметки ставятся в той же транзакции. */
export async function chargeFixPackCreditsForTracks(
  client: PoolClient,
  user: FixAccount,
  tracks: Pick<Track, "fixPackCreditsCharged">[]
): Promise<boolean> {
  if (!shouldDeductFixPackCreditsOnUpload(user)) return true
  const count = countTracksNeedingFixPackCharge(tracks)
  if (!count) return true
  const changed = await clientExecute(client,
    `UPDATE cabinet_users SET purchased_tracks_balance = purchased_tracks_balance - ?
     WHERE id = ? AND purchased_tracks_balance >= ?`,
    [count, user.id, count]
  )
  return changed === 1
}

export async function returnFixPackCredits(client: PoolClient, userId: string, count: number) {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("Некорректное количество треков Fix")
  const changed = await clientExecute(client,
    "UPDATE cabinet_users SET purchased_tracks_balance = COALESCE(purchased_tracks_balance, 0) + ? WHERE id = ?",
    [count, userId]
  )
  if (changed !== 1) throw new Error("Не удалось вернуть слоты Fix")
}
