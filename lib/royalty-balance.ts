import { randomUUID } from "node:crypto"
import type { PoolClient } from "pg"
import { clientExecute, clientQuery } from "./database"

export class RoyaltyConflict extends Error {}

// Сначала блокируем счёт. Пока держим блокировку, новая заявка или перевод не обгонят проверку.
export async function lockRoyaltyAccount(
  client: PoolClient, userId: string, purpose: "balance" | "withdrawal" = "balance"
): Promise<number> {
  // Для вывода проверяем право в том же запросе, который блокирует остаток.
  // Отказ в заявке и обработка отчёта должны оставаться доступными.
  const access = purpose === "withdrawal" ? " AND NOT is_disabled AND kyc_status = 'verified'" : ""
  const [row] = await clientQuery<{ balance: number }>(
    client,
    `SELECT COALESCE(streaming_balance, 0) AS balance FROM cabinet_users WHERE id = ?${access} FOR UPDATE`,
    [userId]
  )
  if (!row && purpose === "withdrawal") {
    throw new RoyaltyConflict("Для вывода роялти нужен активный кабинет с пройденной верификацией")
  }
  if (!row || !Number.isFinite(row.balance)) throw new RoyaltyConflict("Счёт роялти недоступен")
  return row.balance
}

export async function pendingWithdrawalsTotal(client: PoolClient, userId: string): Promise<number> {
  const [row] = await clientQuery<{ reserved: string }>(
    client,
    "SELECT COALESCE(SUM(amount::numeric), 0) AS reserved FROM withdrawal_requests WHERE user_id = ? AND status = 'pending'",
    [userId]
  )
  const reserved = Number(row.reserved)
  if (!Number.isFinite(reserved) || reserved < 0) throw new RoyaltyConflict("Проверьте заявки на вывод")
  return reserved
}

// Для выплаты вызывается после перевода самой заявки из pending в completed в той же транзакции.
export async function postRoyaltyChange(
  client: PoolClient,
  userId: string,
  previous: number,
  next: number,
  type: "royalty_credit" | "admin_adjustment" | "withdrawal",
  operationKey: string,
  note: string
): Promise<void> {
  if (![previous, next].every((n) => Number.isFinite(n) && n >= 0)) {
    throw new RoyaltyConflict("Некорректная сумма операции")
  }
  await lockRoyaltyAccount(client, userId)
  if (previous === next) return
  const reserved = previous > next ? await pendingWithdrawalsTotal(client, userId) : 0
  // Считаем дельту в numeric без изменения точности исторических отчётов.
  const changed = await clientExecute(
    client,
    `WITH movement AS (SELECT ?::numeric - ?::numeric AS delta)
     UPDATE cabinet_users
     SET streaming_balance = (COALESCE(streaming_balance, 0)::numeric + delta)::double precision
     FROM movement WHERE id = ? AND (delta >= 0 OR COALESCE(streaming_balance, 0)::numeric + delta >= ?::numeric)`,
    [next, previous, userId, reserved]
  )
  if (changed !== 1) throw new RoyaltyConflict("Недостаточно свободных роялти с учётом заявок на вывод")
  await clientExecute(
    client,
    `INSERT INTO cabinet_balance_transactions
     (id, user_id, type, amount, royalty_delta, wallet_delta, operation_key, note, created_at)
     SELECT ?, ?, ?, ABS(delta), delta, 0, ?, ?, NOW()
     FROM (SELECT ?::numeric - ?::numeric AS delta) AS movement`,
    [randomUUID(), userId, type, operationKey, note, next, previous]
  )
}
