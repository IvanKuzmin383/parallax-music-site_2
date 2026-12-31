import crypto from "crypto"
import type { PoolClient } from "pg"
import { pendingWithdrawalsTotal } from "./royalty-balance"
import {
  clientExecute,
  clientQuery,
  normalizePgTimestamptz,
  query,
  withTransaction,
} from "@/lib/database"
import { getCabinetUserByEmail, getCabinetUserById } from "@/lib/cabinet-users"

export type BalanceTransactionType =
  | "royalty_to_wallet"
  | "royalty_credit"
  | "withdrawal"
  | "topup"
  | "service_payment"
  | "refund"
  | "referral_bonus"
  | "achievement_reward"
  | "admin_adjustment"

export type BalanceTransaction = {
  id: string
  userId: string
  type: BalanceTransactionType | string
  amount: number
  royaltyDelta: number
  walletDelta: number
  note: string | null
  createdAt: string
}

export const BALANCE_TRANSACTION_LABELS: Record<string, string> = {
  royalty_to_wallet: "Перевод роялти на баланс",
  royalty_credit: "Начисление роялти",
  withdrawal: "Вывод роялти",
  topup: "Пополнение",
  service_payment: "Оплата услуги",
  refund: "Возврат",
  referral_bonus: "Партнёрский бонус",
  achievement_reward: "Награда за достижение",
  admin_adjustment: "Корректировка админом",
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

type TxRow = {
  id: string
  user_id: string
  type: string
  amount: number | string
  royalty_delta: number | string
  wallet_delta: number | string
  note: string | null
  created_at: string | Date
  reversal_of?: string | null
}

function rowToTx(row: TxRow): BalanceTransaction {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    amount: Number(row.amount) || 0,
    royaltyDelta: Number(row.royalty_delta) || 0,
    walletDelta: Number(row.wallet_delta) || 0,
    note: row.note,
    createdAt: normalizePgTimestamptz(row.created_at),
  }
}

export async function listBalanceTransactions(
  userId: string,
  limit = 50
): Promise<BalanceTransaction[]> {
  const rows = await query<TxRow>(
    `
    SELECT * FROM cabinet_balance_transactions
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT ?
    `,
    [userId, Math.max(1, Math.min(limit, 200))]
  )
  return rows.map(rowToTx)
}

export type TransferRoyaltyResult =
  | {
      ok: true
      amount: number
      streamingBalance: number
      walletBalance: number
      transaction: BalanceTransaction
    }
  | { ok: false; error: string; status: number }

/**
 * Перевод с роялти (streaming_balance) на баланс кабинета (wallet_balance).
 */
export async function transferRoyaltyToWallet(params: {
  userEmail: string
  amount: number
}): Promise<TransferRoyaltyResult> {
  const user = await getCabinetUserByEmail(params.userEmail)
  if (!user) return { ok: false, error: "Пользователь не найден", status: 404 }

  const amount = roundMoney(params.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: "Укажите сумму больше 0", status: 400 }
  }

  try {
    const result = await withTransaction(async (client) => {
      const rows = await clientQuery<{
        streaming_balance: number | string | null
        wallet_balance: number | string | null
      }>(
        client,
        `
        SELECT streaming_balance, wallet_balance
        FROM cabinet_users
        WHERE id = ?
        FOR UPDATE
        `,
        [user.id]
      )
      const row = rows[0]
      if (!row) throw new Error("USER_NOT_FOUND")

      const royalty = roundMoney(Number(row.streaming_balance) || 0)
      const wallet = roundMoney(Number(row.wallet_balance) || 0)
      const available = Math.max(0, roundMoney(royalty - await pendingWithdrawalsTotal(client, user.id)))
      if (amount > available) {
        const err = new Error("INSUFFICIENT_ROYALTY")
        ;(err as Error & { royalty: number }).royalty = available
        throw err
      }

      const nextRoyalty = roundMoney(royalty - amount)
      const nextWallet = roundMoney(wallet + amount)
      const now = new Date().toISOString()
      const txId = crypto.randomUUID()

      await clientExecute(
        client,
        `
        UPDATE cabinet_users
        SET streaming_balance = ?, wallet_balance = ?
        WHERE id = ?
        `,
        [nextRoyalty, nextWallet, user.id]
      )

      await clientExecute(
        client,
        `
        INSERT INTO cabinet_balance_transactions (
          id, user_id, type, amount, royalty_delta, wallet_delta, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          txId,
          user.id,
          "royalty_to_wallet",
          amount,
          -amount,
          amount,
          "Перевод роялти на баланс",
          now,
        ]
      )

      return {
        amount,
        streamingBalance: nextRoyalty,
        walletBalance: nextWallet,
        transaction: {
          id: txId,
          userId: user.id,
          type: "royalty_to_wallet" as const,
          amount,
          royaltyDelta: -amount,
          walletDelta: amount,
          note: "Перевод роялти на баланс",
          createdAt: now,
        },
      }
    })

    const { tryNotifyRoyaltyToWallet } = await import("@/lib/cabinet-notifications")
    await tryNotifyRoyaltyToWallet({ userId: user.id, amount: result.amount })

    return { ok: true, ...result }
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "INSUFFICIENT_ROYALTY") {
        const royalty = (error as Error & { royalty?: number }).royalty
        return {
          ok: false,
          error:
            royalty != null
              ? `Недостаточно роялти (доступно ${royalty.toLocaleString("ru-RU")} ₽)`
              : "Недостаточно роялти",
          status: 400,
        }
      }
      if (error.message === "USER_NOT_FOUND") {
        return { ok: false, error: "Пользователь не найден", status: 404 }
      }
    }
    console.error("[cabinet-balance] transferRoyaltyToWallet failed:", error)
    return { ok: false, error: "Не удалось выполнить перевод", status: 500 }
  }
}

export async function getUserBalancesByEmail(email: string): Promise<{
  streamingBalance: number
  walletBalance: number
} | null> {
  const user = await getCabinetUserByEmail(email)
  if (!user) return null
  const fresh = await getCabinetUserById(user.id)
  if (!fresh) return null
  return {
    streamingBalance: roundMoney(fresh.streamingBalance ?? 0),
    walletBalance: roundMoney(fresh.walletBalance ?? 0),
  }
}

export type CreditWalletTopupResult =
  | { ok: true; amount: number; walletBalance: number; transaction: BalanceTransaction }
  | { ok: false; error: string }

export class WalletOperationError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

type WalletMovement = {
  userId: string
  amount: number
  note: string
} & (
  | { type: "service_payment" | "refund"; key: string }
  | { type: "topup" | "referral_bonus" | "achievement_reward"; key?: string }
)

export type WalletMovementResult = {
  amount: number
  walletBalance: number
  transaction: BalanceTransaction
  reused: boolean
}

export type DebitWalletForServiceResult =
  | ({ ok: true } & WalletMovementResult)
  | { ok: false; error: string; status: number }

function conflict(): never {
  throw new WalletOperationError("Операция требует сверки с историей баланса", 409)
}

// Только для строк до миграции 049. Точные прежние форматы, без поиска ID по подстроке.
function legacyMovementNote(type: WalletMovement["type"], key: string): string {
  const jobId = key.startsWith("ai-tracks:") ? key.slice("ai-tracks:".length) : null
  switch (type) {
    case "service_payment":
      return jobId ? `AI-генерация музыки (${jobId})` : `Оплата услуги с баланса (заказ ${key})`
    case "refund":
      return jobId ? `Возврат AI-генерации (${jobId})` : `Возврат за услугу на баланс (заказ ${key})`
    case "topup":
      return `Пополнение баланса (заказ ${key})`
    case "referral_bonus":
      return ` (заказ ${key.replace(/^ref-order:/, "")})`
    case "achievement_reward":
      return ` (${key.replace(/^ach:/, "")})`
  }
}

async function findWalletMovement(
  client: PoolClient,
  userId: string,
  type: WalletMovement["type"],
  key: string,
  amount: number
): Promise<TxRow | undefined> {
  const legacy = legacyMovementNote(type, key)
  const suffix = type === "referral_bonus" || type === "achievement_reward"
  const rows = await clientQuery<TxRow>(
    client,
    `SELECT * FROM cabinet_balance_transactions WHERE user_id = ? AND type = ?
       AND (operation_key = ? OR (operation_key IS NULL AND
         ${suffix ? "RIGHT(note, LENGTH(?::text)) = ?" : "note = ?"}))
     LIMIT 2`,
    [userId, type, key, ...(suffix ? [legacy, legacy] : [legacy])]
  )
  if (rows.length > 1) conflict()
  const previous = rows[0]
  if (previous && (
    roundMoney(Number(previous.amount)) !== amount ||
    roundMoney(Number(previous.wallet_delta)) !== (type === "service_payment" ? -amount : amount)
  )) conflict()
  return previous
}

/** Владелец транзакции должен откатить её при любом исключении. */
export async function applyWalletMovement(
  client: PoolClient,
  movement: WalletMovement
): Promise<WalletMovementResult> {
  const { userId, type, note } = movement
  const key = movement.key?.trim()
  const amount = roundMoney(movement.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new WalletOperationError("Сумма должна быть больше 0", 400)
  }
  if (!key && (movement.key != null || type === "service_payment" || type === "refund")) {
    throw new WalletOperationError("Не указан ключ операции", 400)
  }

  // При READ COMMITTED проверяем повторы после захвата строки владельца.
  const [user] = await clientQuery<{ wallet_balance: number | string }>(
    client,
    "SELECT wallet_balance FROM cabinet_users WHERE id = ? FOR UPDATE",
    [userId]
  )
  if (!user) throw new WalletOperationError("Пользователь не найден", 404)
  const wallet = roundMoney(Number(user.wallet_balance))
  if (!Number.isFinite(wallet)) conflict()

  let reversalOf: string | null = null
  if (key) {
    if (type === "refund") {
      const debit = await findWalletMovement(client, userId, "service_payment", key, amount)
      if (!debit) conflict()
      reversalOf = debit.id
    }
    const previous = await findWalletMovement(client, userId, type, key, amount)
    if (previous) {
      if (type === "refund" && previous.reversal_of && previous.reversal_of !== reversalOf) conflict()
      return { amount, walletBalance: wallet, transaction: rowToTx(previous), reused: true }
    }
  }

  if (type === "service_payment" && wallet < amount) {
    throw new WalletOperationError("Недостаточно средств на балансе", 400)
  }
  const walletDelta = type === "service_payment" ? -amount : amount
  const walletBalance = roundMoney(wallet + walletDelta)
  const [row] = await clientQuery<TxRow>(
    client,
    `INSERT INTO cabinet_balance_transactions (
       id, user_id, type, amount, royalty_delta, wallet_delta, note, created_at, operation_key, reversal_of
     ) VALUES (?, ?, ?, ?, 0, ?, ?, NOW(), ?, ?) RETURNING *`,
    [crypto.randomUUID(), userId, type, amount, walletDelta, note, key ?? null, reversalOf]
  )
  await clientExecute(client, "UPDATE cabinet_users SET wallet_balance = ? WHERE id = ?", [walletBalance, userId])
  return { amount, walletBalance, transaction: rowToTx(row), reused: false }
}

async function postWalletMovement(movement: WalletMovement): Promise<DebitWalletForServiceResult> {
  try {
    const result = await withTransaction((client) => applyWalletMovement(client, movement))
    return { ok: true, ...result }
  } catch (error) {
    if (error instanceof WalletOperationError) {
      return { ok: false, error: error.message, status: error.status }
    }
    console.error("[cabinet-balance] wallet operation failed", error)
    return { ok: false, error: "Не удалось подтвердить операцию по балансу", status: 500 }
  }
}

export async function creditWalletTopup(params: {
  userId: string
  amount: number
  note?: string
  orderId?: string
}): Promise<CreditWalletTopupResult> {
  const result = await postWalletMovement({
    userId: params.userId,
    amount: params.amount,
    type: "topup",
    key: params.orderId,
    note: params.note?.trim() || (params.orderId
      ? `Пополнение баланса (заказ ${params.orderId})`
      : "Пополнение баланса"),
  })
  if (result.ok && !result.reused) {
    try {
      const { tryEvaluateAchievements } = await import("@/lib/cabinet-achievements")
      await tryEvaluateAchievements(params.userId)
    } catch {
      // Не менять результат уже проведённого пополнения.
    }
  }
  return result
}

export async function creditWalletBonus(params: {
  userId: string
  amount: number
  type: "referral_bonus" | "achievement_reward"
  note: string
  idempotencyToken?: string
}): Promise<CreditWalletTopupResult> {
  const result = await postWalletMovement({
    userId: params.userId,
    amount: params.amount,
    type: params.type,
    key: params.idempotencyToken,
    note: params.note.trim() || "Бонус",
  })
  // Сохранить контракт уведомлений для уже начисленного реферального бонуса.
  if (result.ok && result.reused) {
    return { ...result, transaction: { ...result.transaction, id: "existing" } }
  }
  return result
}

export type CreditRoyaltyResult =
  | { ok: true; amount: number; streamingBalance: number; transaction: BalanceTransaction }
  | { ok: false; error: string }

/** Начисление роялти на streaming_balance + запись в журнал. */
export async function creditRoyalty(params: {
  userId: string
  amount: number
  note?: string
}): Promise<CreditRoyaltyResult> {
  const amount = roundMoney(params.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: "Сумма должна быть больше 0" }
  }

  try {
    const result = await withTransaction(async (client) => {
      const rows = await clientQuery<{ streaming_balance: number | string | null }>(
        client,
        `SELECT streaming_balance FROM cabinet_users WHERE id = ? FOR UPDATE`,
        [params.userId]
      )
      const row = rows[0]
      if (!row) throw new Error("USER_NOT_FOUND")

      const nextRoyalty = roundMoney((Number(row.streaming_balance) || 0) + amount)
      const now = new Date().toISOString()
      const txId = crypto.randomUUID()
      const note = params.note?.trim() || "Начисление роялти"

      await clientExecute(
        client,
        `UPDATE cabinet_users SET streaming_balance = ? WHERE id = ?`,
        [nextRoyalty, params.userId]
      )
      await clientExecute(
        client,
        `
        INSERT INTO cabinet_balance_transactions (
          id, user_id, type, amount, royalty_delta, wallet_delta, note, created_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?)
        `,
        [txId, params.userId, "royalty_credit", amount, amount, note, now]
      )

      return {
        amount,
        streamingBalance: nextRoyalty,
        transaction: {
          id: txId,
          userId: params.userId,
          type: "royalty_credit" as const,
          amount,
          royaltyDelta: amount,
          walletDelta: 0,
          note,
          createdAt: now,
        },
      }
    })
    return { ok: true, ...result }
  } catch (error) {
    if (error instanceof Error && error.message === "USER_NOT_FOUND") {
      return { ok: false, error: "Пользователь не найден" }
    }
    console.error("[cabinet-balance] creditRoyalty failed:", error)
    return { ok: false, error: "Не удалось начислить роялти" }
  }
}

type WalletServicePayment = {
  userId: string
  amount: number
  orderId: string
  note?: string
}

export function debitWalletForServicePayment(params: WalletServicePayment): Promise<DebitWalletForServiceResult> {
  return postWalletMovement({
    type: "service_payment",
    userId: params.userId,
    amount: params.amount,
    key: params.orderId,
    note: params.note?.trim() || `Оплата услуги с баланса (заказ ${params.orderId})`,
  })
}

export function refundWalletForServicePayment(params: WalletServicePayment): Promise<DebitWalletForServiceResult> {
  return postWalletMovement({
    type: "refund",
    userId: params.userId,
    amount: params.amount,
    key: params.orderId,
    note: params.note?.trim() || `Возврат за услугу на баланс (заказ ${params.orderId})`,
  })
}

export type AdminSetBalancesResult =
  | {
      ok: true
      streamingBalance: number
      walletBalance: number
      transaction: BalanceTransaction | null
    }
  | { ok: false; error: string; status: number }

/**
 * Админ: установить абсолютные значения балансов с записью в журнал.
 * Обязательна причина (note).
 */
export async function adminSetBalances(params: {
  userId: string
  streamingBalance?: number
  walletBalance?: number
  note: string
}): Promise<AdminSetBalancesResult> {
  const note = params.note.trim()
  if (note.length < 3) {
    return { ok: false, error: "Укажите причину корректировки (минимум 3 символа)", status: 400 }
  }

  const hasStreaming = typeof params.streamingBalance === "number"
  const hasWallet = typeof params.walletBalance === "number"
  if (!hasStreaming && !hasWallet) {
    return { ok: false, error: "Укажите хотя бы один баланс", status: 400 }
  }
  if (hasStreaming && (!Number.isFinite(params.streamingBalance!) || params.streamingBalance! < 0)) {
    return { ok: false, error: "Роялти не может быть отрицательным", status: 400 }
  }
  if (hasWallet && (!Number.isFinite(params.walletBalance!) || params.walletBalance! < 0)) {
    return { ok: false, error: "Баланс кабинета не может быть отрицательным", status: 400 }
  }

  try {
    const result = await withTransaction(async (client) => {
      const rows = await clientQuery<{
        streaming_balance: number | string | null
        wallet_balance: number | string | null
      }>(
        client,
        `SELECT streaming_balance, wallet_balance FROM cabinet_users WHERE id = ? FOR UPDATE`,
        [params.userId]
      )
      const row = rows[0]
      if (!row) throw new Error("USER_NOT_FOUND")

      const prevRoyalty = roundMoney(Number(row.streaming_balance) || 0)
      const prevWallet = roundMoney(Number(row.wallet_balance) || 0)
      const nextRoyalty = hasStreaming
        ? roundMoney(params.streamingBalance!)
        : prevRoyalty
      const nextWallet = hasWallet ? roundMoney(params.walletBalance!) : prevWallet
      const royaltyDelta = roundMoney(nextRoyalty - prevRoyalty)
      const walletDelta = roundMoney(nextWallet - prevWallet)
      if (royaltyDelta < 0 && nextRoyalty < await pendingWithdrawalsTotal(client, params.userId)) {
        throw new WalletOperationError("Часть роялти зарезервирована для вывода", 409)
      }

      if (royaltyDelta === 0 && walletDelta === 0) {
        return {
          streamingBalance: nextRoyalty,
          walletBalance: nextWallet,
          transaction: null as BalanceTransaction | null,
        }
      }

      await clientExecute(
        client,
        `UPDATE cabinet_users SET streaming_balance = ?, wallet_balance = ? WHERE id = ?`,
        [nextRoyalty, nextWallet, params.userId]
      )

      const now = new Date().toISOString()
      const txId = crypto.randomUUID()
      const amount = roundMoney(Math.abs(royaltyDelta) + Math.abs(walletDelta))
      const fullNote = [
        note,
        royaltyDelta !== 0
          ? `роялти ${prevRoyalty.toLocaleString("ru-RU")} → ${nextRoyalty.toLocaleString("ru-RU")}`
          : null,
        walletDelta !== 0
          ? `кабинет ${prevWallet.toLocaleString("ru-RU")} → ${nextWallet.toLocaleString("ru-RU")}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")

      await clientExecute(
        client,
        `
        INSERT INTO cabinet_balance_transactions (
          id, user_id, type, amount, royalty_delta, wallet_delta, note, created_at
        ) VALUES (?, ?, 'admin_adjustment', ?, ?, ?, ?, ?)
        `,
        [txId, params.userId, amount, royaltyDelta, walletDelta, fullNote, now]
      )

      return {
        streamingBalance: nextRoyalty,
        walletBalance: nextWallet,
        transaction: {
          id: txId,
          userId: params.userId,
          type: "admin_adjustment" as const,
          amount,
          royaltyDelta,
          walletDelta,
          note: fullNote,
          createdAt: now,
        } satisfies BalanceTransaction,
      }
    })

    return { ok: true, ...result }
  } catch (error) {
    if (error instanceof Error && error.message === "USER_NOT_FOUND") {
      return { ok: false, error: "Пользователь не найден", status: 404 }
    }
    if (error instanceof WalletOperationError) {
      return { ok: false, error: error.message, status: error.status }
    }
    console.error("[cabinet-balance] adminSetBalances failed:", error)
    return { ok: false, error: "Не удалось обновить балансы", status: 500 }
  }
}
