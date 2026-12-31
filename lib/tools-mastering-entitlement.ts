import type { PoolClient } from "pg"
import { clientExecute, clientQuery, withTransaction, queryOne } from "@/lib/database"
import { getServicePriceRub } from "@/lib/service-prices"
import {
  TOOLS_MASTERING_CREDITS_PER_PURCHASE,
  TOOLS_MASTERING_DOWNLOAD_PRICE_RUB,
  type ToolsMasteringEntitlement,
} from "@/lib/tools-mastering-pricing"

export type { ToolsMasteringEntitlement }

type EntitlementRow = {
  tools_mastering_free_used: boolean | null
  tools_mastering_credits: number | null
}

function rowToEntitlement(
  row: EntitlementRow | null | undefined,
  priceRub: number
): ToolsMasteringEntitlement {
  const freeUsed = row?.tools_mastering_free_used === true
  const credits = Math.max(0, Number(row?.tools_mastering_credits ?? 0) || 0)
  return {
    freeUsed,
    freeAvailable: !freeUsed,
    credits,
    canDownload: !freeUsed || credits > 0,
    priceRub,
  }
}

async function masteringPriceRub(): Promise<number> {
  try {
    return await getServicePriceRub("tools_mastering")
  } catch {
    return TOOLS_MASTERING_DOWNLOAD_PRICE_RUB
  }
}

export async function getToolsMasteringEntitlement(userId: string): Promise<ToolsMasteringEntitlement> {
  const [row, priceRub] = await Promise.all([
    queryOne<EntitlementRow>(
      `SELECT tools_mastering_free_used, tools_mastering_credits FROM cabinet_users WHERE id = ?`,
      [userId]
    ),
    masteringPriceRub(),
  ])
  return rowToEntitlement(row, priceRub)
}

/** Одна блокировка для повтора загрузки и расходования права на скачивание. */
export async function lockMasteringEntitlement(client: PoolClient, userId: string, priceRub: number) {
  const row = await queryOne<EntitlementRow>(
    "SELECT tools_mastering_free_used, tools_mastering_credits FROM cabinet_users WHERE id = ? FOR UPDATE",
    [userId], client
  )
  return row ? rowToEntitlement(row, priceRub) : null
}

/** Вызывается только внутри транзакции публикации сохранённого файла. */
export async function consumeLockedMasteringDownload(
  client: PoolClient, userId: string, current: ToolsMasteringEntitlement
) {
  const used = current.freeAvailable ? "free" : "credit"
  const row = await queryOne<EntitlementRow>(
    `UPDATE cabinet_users
     SET tools_mastering_free_used = TRUE,
         tools_mastering_credits = tools_mastering_credits - CASE WHEN tools_mastering_free_used THEN 1 ELSE 0 END
     WHERE id = ? AND (NOT tools_mastering_free_used OR tools_mastering_credits > 0)
     RETURNING tools_mastering_free_used, tools_mastering_credits`, [userId], client
  )
  if (!row) throw new Error("MASTERING_ENTITLEMENT_CHANGED")
  return { used, entitlement: rowToEntitlement(row, current.priceRub) } as const
}

export async function addToolsMasteringCredits(
  userId: string,
  addCredits: number = TOOLS_MASTERING_CREDITS_PER_PURCHASE
): Promise<ToolsMasteringEntitlement | null> {
  const add = Math.max(0, Math.floor(addCredits))
  if (add <= 0) return getToolsMasteringEntitlement(userId)

  const priceRub = await masteringPriceRub()
  return withTransaction(async (client) => {
    const rows = await clientQuery<EntitlementRow>(
      client,
      `SELECT tools_mastering_free_used, tools_mastering_credits FROM cabinet_users WHERE id = ? FOR UPDATE`,
      [userId]
    )
    const row = rows[0]
    if (!row) return null

    const credits = Math.max(0, Number(row.tools_mastering_credits ?? 0) || 0) + add
    await clientExecute(
      client,
      `UPDATE cabinet_users SET tools_mastering_credits = ? WHERE id = ?`,
      [credits, userId]
    )
    return {
      freeUsed: row.tools_mastering_free_used === true,
      freeAvailable: row.tools_mastering_free_used !== true,
      credits,
      canDownload: row.tools_mastering_free_used !== true || credits > 0,
      priceRub,
    }
  })
}
