import crypto from "crypto"
import { query, queryOne, clientQuery, withTransaction } from "./database"
import { lockRoyaltyAccount, pendingWithdrawalsTotal, postRoyaltyChange, RoyaltyConflict } from "./royalty-balance"
import {
  isWithdrawalRecipientStatus,
  type WithdrawalPayoutSnapshot,
  type WithdrawalRecipientStatus,
} from "./withdrawal-payout-calc"

export type WithdrawalStatus = "pending" | "rejected" | "completed"

export interface WithdrawalRequest {
  id: string
  userId: string
  amount: number
  type: "sbp" | "card"
  phone?: string
  cardNumber?: string
  bank?: string
  recipientName: string
  recipientStatus?: WithdrawalRecipientStatus
  payoutGross?: number
  payoutNdfl?: number
  payoutInsurance?: number
  payoutNet?: number
  status: WithdrawalStatus
  createdAt: string
  updatedAt: string
}

interface WithdrawalRequestRow {
  id: string
  user_id: string
  amount: number | string
  type: string
  phone: string | null
  card_number: string | null
  bank: string | null
  recipient_name: string
  recipient_status: string | null
  payout_gross: number | string | null
  payout_ndfl: number | string | null
  payout_insurance: number | string | null
  payout_net: number | string | null
  status: string
  created_at: string
  updated_at: string
}

function toOptionalNumber(value: unknown): number | undefined {
  if (value == null || value === "") return undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

function rowToWithdrawal(row: WithdrawalRequestRow): WithdrawalRequest {
  const recipientStatus =
    row.recipient_status && isWithdrawalRecipientStatus(row.recipient_status)
      ? row.recipient_status
      : undefined
  return {
    id: row.id,
    userId: row.user_id,
    amount: Number(row.amount),
    type: row.type as "sbp" | "card",
    phone: row.phone ?? undefined,
    cardNumber: row.card_number ?? undefined,
    bank: row.bank ?? undefined,
    recipientName: row.recipient_name,
    recipientStatus,
    payoutGross: toOptionalNumber(row.payout_gross),
    payoutNdfl: toOptionalNumber(row.payout_ndfl),
    payoutInsurance: toOptionalNumber(row.payout_insurance),
    payoutNet: toOptionalNumber(row.payout_net),
    status: row.status as WithdrawalStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function getAllWithdrawalRequests(): Promise<WithdrawalRequest[]> {
  const rows = await query<WithdrawalRequestRow>("SELECT * FROM withdrawal_requests")
  return rows.map(rowToWithdrawal)
}

export async function getWithdrawalRequestsByUserId(userId: string): Promise<WithdrawalRequest[]> {
  const rows = await query<WithdrawalRequestRow>("SELECT * FROM withdrawal_requests WHERE user_id = ?", [userId])
  return rows.map(rowToWithdrawal)
}

export async function getWithdrawalRequestById(id: string): Promise<WithdrawalRequest | null> {
  const row = await queryOne<WithdrawalRequestRow>("SELECT * FROM withdrawal_requests WHERE id = ?", [id])
  return row ? rowToWithdrawal(row) : null
}

export async function createWithdrawalRequest(
  userId: string,
  payout: WithdrawalPayoutSnapshot,
  type: "sbp" | "card",
  recipientName: string,
  phone?: string,
  cardNumber?: string,
  bank?: string
): Promise<WithdrawalRequest> {
  const now = new Date().toISOString()
  const id = crypto.randomUUID()

  return withTransaction(async (client) => {
    const balance = await lockRoyaltyAccount(client, userId, "withdrawal")
    if (!Number.isFinite(payout.amount) || payout.amount <= 0 || payout.amount > balance) {
      throw new RoyaltyConflict("Недостаточно средств на балансе")
    }
    if ((await pendingWithdrawalsTotal(client, userId)) > 0) {
      throw new RoyaltyConflict("Предыдущая заявка ещё в обработке")
    }
    const [created] = await clientQuery<WithdrawalRequestRow>(
      client,
      `
      INSERT INTO withdrawal_requests (
        id, user_id, amount, type, phone, card_number, bank, recipient_name,
        recipient_status, payout_gross, payout_ndfl, payout_insurance, payout_net,
        status, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      RETURNING *
    `,
      [
        id,
        userId,
        payout.amount,
        type,
        phone ?? null,
        cardNumber ?? null,
        bank ?? null,
        recipientName,
        payout.recipientStatus,
        payout.payoutGross,
        payout.payoutNdfl,
        payout.payoutInsurance,
        payout.payoutNet,
        now,
        now,
      ]
    )
    return rowToWithdrawal(created)
  })
}

export async function updateWithdrawalRequestStatus(
  id: string,
  status: WithdrawalStatus
): Promise<WithdrawalRequest | null> {
  const result = await withTransaction(async (client) => {
    const [row] = await clientQuery<WithdrawalRequestRow>(
      client, "SELECT * FROM withdrawal_requests WHERE id = ? FOR UPDATE", [id]
    )
    if (!row) return null
    if (row.status === status) return { request: rowToWithdrawal(row), changed: false }
    if (row.status !== "pending") {
      throw new RoyaltyConflict("Заявка уже закрыта. Для корректировки необходима сверка выплаты")
    }

    await lockRoyaltyAccount(client, row.user_id, status === "completed" ? "withdrawal" : "balance")
    const [updated] = await clientQuery<WithdrawalRequestRow>(
      client,
      "UPDATE withdrawal_requests SET status = ?, updated_at = NOW() WHERE id = ? AND status = 'pending' RETURNING *",
      [status, id]
    )
    if (!updated) throw new RoyaltyConflict("Статус изменился. Обновите список заявок")
    if (status === "completed") {
      await postRoyaltyChange(
        client, row.user_id, Number(row.amount), 0, "withdrawal", `withdrawal:${id}`, "Вывод роялти"
      )
    }
    return { request: rowToWithdrawal(updated), changed: true }
  })

  if (!result) return null
  if (result.changed && (status === "completed" || status === "rejected")) {
    try {
      const { tryNotifyWithdrawalStatus } = await import("@/lib/cabinet-notifications")
      await tryNotifyWithdrawalStatus({
        userId: result.request.userId,
        withdrawalId: id,
        amount: result.request.amount,
        status,
      })
    } catch {
      console.error("[withdrawal-requests] status notification failed", { id })
    }
  }
  return result.request
}
