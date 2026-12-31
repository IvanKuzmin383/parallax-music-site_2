import assert from "node:assert/strict"
import test from "node:test"
import type { PoolClient } from "pg"
import { applyAiTracksPayment } from "./ai-tracks-billing"
import { applyWalletMovement, WalletOperationError } from "./cabinet-balance"

type Row = {
  id: string
  user_id: string
  type: string
  wallet_delta: number
  amount: number
  note: string
  operation_key: string | null
  reversal_of: string | null
}

// Изолированная проверка бизнес-правил. Реальную конкуренцию и ограничения проверяем на PostgreSQL.
function ledger(initial = 1000) {
  const rows: Row[] = []
  let balance = initial
  let locked = false
  const client = {
    async query(sql: string, values: unknown[]) {
      if (sql.includes("FROM cabinet_users") && sql.includes("FOR UPDATE")) {
        locked = true
        return { rows: [{ wallet_balance: balance }] }
      }
      assert.equal(locked, true, "сначала нужна блокировка счёта")
      if (sql.includes("FROM cabinet_balance_transactions")) {
        const [owner, type, key, note] = values
        return { rows: rows.filter((r) =>
          r.user_id === owner && r.type === type &&
          (r.operation_key === key || (r.operation_key === null && r.note === note))
        ) }
      }
      if (sql.includes("INSERT INTO cabinet_balance_transactions")) {
        const [id, user_id, type, amount, wallet_delta, note, operation_key, reversal_of] = values
        const row = { id, user_id, type, amount, wallet_delta, note, operation_key, reversal_of } as Row
        rows.push(row)
        return { rows: [row] }
      }
      if (sql.includes("UPDATE cabinet_users SET wallet_balance")) {
        balance = Number(values[0])
        locked = false
        return { rowCount: 1 }
      }
      throw new Error("Неожиданный запрос")
    },
  } as unknown as PoolClient
  return { client, rows, balance: () => balance }
}

const payment = { userId: "artist", jobId: "track-1", priceRub: 100 }
const conflict = (e: unknown) => e instanceof WalletOperationError && e.status === 409

test("повтор списания и возврата AI сохраняет движение и ссылку на исходное списание", async () => {
  const { client, rows, balance } = ledger()
  const debit = await applyAiTracksPayment(client, "service_payment", payment)
  assert.equal(rows[0].operation_key, "ai-tracks:track-1")
  rows[0].note = "Отредактированное описание"
  const repeat = await applyAiTracksPayment(client, "service_payment", payment)
  assert.equal(repeat.reused, true)
  assert.equal(repeat.transaction.id, debit.transaction.id)
  assert.equal(balance(), 900)
  const refund = await applyAiTracksPayment(client, "refund", payment)
  const repeatedRefund = await applyAiTracksPayment(client, "refund", payment)
  assert.equal(repeatedRefund.transaction.id, refund.transaction.id)
  assert.equal(rows.length, 2)
  assert.equal(rows[1].reversal_of, debit.transaction.id)
  assert.equal(balance(), 1000)
})

test("чужой, отсутствующий или несовпадающий платёж не допускает возврата", async () => {
  const { client, rows, balance } = ledger()
  await assert.rejects(applyAiTracksPayment(client, "refund", payment), conflict)
  await applyAiTracksPayment(client, "service_payment", payment)
  const changed = { ...payment, priceRub: 150 }
  await assert.rejects(applyAiTracksPayment(client, "service_payment", changed), conflict)
  await assert.rejects(applyAiTracksPayment(client, "refund", changed), conflict)
  await assert.rejects(applyAiTracksPayment(client, "refund", { ...payment, userId: "other" }), conflict)
  assert.equal(rows.length, 1)
  assert.equal(balance(), 900)
})

test("старый формат AI распознаётся точно, неоднозначное списание требует сверки", async () => {
  const { client, rows, balance } = ledger(900)
  rows.push({
    id: "legacy", user_id: "artist", amount: 100, wallet_delta: -100,
    type: "service_payment", note: "AI-генерация музыки (track-1)",
    operation_key: null, reversal_of: null,
  })
  const repeat = await applyAiTracksPayment(client, "service_payment", payment)
  assert.equal(repeat.transaction.id, "legacy")
  rows.push({ ...rows[0], id: "other-legacy" })
  await assert.rejects(applyAiTracksPayment(client, "refund", payment), conflict)
  assert.equal(balance(), 900)
})

test("пополнение определяется владельцем и ключом, надпись не влияет на повтор", async () => {
  const { client, rows, balance } = ledger(0)
  const topup = { type: "topup" as const, userId: "artist", key: "t-1", amount: 12.34, note: "Заказ" }
  await applyWalletMovement(client, topup)
  await applyWalletMovement(client, { ...topup, note: "Другой текст" })
  await applyWalletMovement(client, { ...topup, key: "t-10" })
  assert.equal(rows.length, 2)
  assert.equal(balance(), 24.68)
})
