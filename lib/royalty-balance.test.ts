import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { applyMigrations } from "./db"
import { closePool, getPool } from "./database"
import { getReportById, updateReport, deleteReport } from "./streaming-reports"
import { createWithdrawalRequest, updateWithdrawalRequestStatus } from "./withdrawal-requests"
import { snapshotWithdrawalPayout } from "./withdrawal-payout-calc"
import { transferRoyaltyToWallet } from "./cabinet-balance"
import { claimRecurringSubscriptionOrder, getPaidFixPackOrdersByEmail, getPaidOrdersByEmail, updateOrderStatus } from "./orders"
import { applyFixPackCreditsOnRegister } from "./fulfill-fix-pack-order"
import { RoyaltyConflict } from "./royalty-balance"
import { appendSupportMessage } from "./support-chat"

test("роялти, заявки и статусы заказов на изолированной БД", async (t) => {
  // Драйвер подменяется до первого запроса. Ни один адрес рабочей БД не используется.
  const previous = process.env.DATABASE_URL
  process.env.DATABASE_URL = "postgresql://test@127.0.0.1:1/isolated"
  const db = new PGlite({ extensions: { citext } })
  const folder = await mkdtemp(path.join(tmpdir(), "royalty-test-"))
  t.after(async () => {
    await closePool()
    if (previous === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = previous
    await db.close()
    await rm(folder, { recursive: true, force: true })
  })
  const pool = getPool()
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })

  await applyMigrations()
  await applyMigrations()
  const file = path.join(folder, "test.csv")
  await writeFile(file, "test")
  await db.exec(`
    INSERT INTO cabinet_users(id, email, password_hash, created_at, streaming_balance)
    VALUES ('artist','artist@example.invalid','-',NOW(),100);
  `)
  await db.query(`INSERT INTO streaming_reports(id, user_id, amount, file_name, file_path, created_at, updated_at)
    VALUES ('report', 'artist', 100, 'test.csv', $1, NOW(), NOW())`, [file])
  async function balance() {
    return (await db.query<{ streaming_balance: number }>(
      "SELECT streaming_balance FROM cabinet_users WHERE id = 'artist'"
    )).rows[0].streaming_balance
  }

  const original = (await getReportById("report"))!
  await db.exec(`CREATE FUNCTION refuse_change() RETURNS TRIGGER AS $$
    BEGIN RAISE EXCEPTION 'test rollback'; END; $$ LANGUAGE plpgsql;
    CREATE TRIGGER rollback_report BEFORE UPDATE OR DELETE ON streaming_reports
    FOR EACH ROW EXECUTE FUNCTION refuse_change();`)
  await assert.rejects(updateReport("report", { amount: 150 }), /test rollback/)
  await assert.rejects(deleteReport("report"), /test rollback/)
  assert.equal(await readFile(file, "utf8"), "test")
  assert.equal(await balance(), 100)
  assert.equal((await getReportById("report"))?.amount, 100)
  await db.exec("DROP TRIGGER rollback_report ON streaming_reports")
  await updateReport("report", { amount: 150 }, original.updatedAt)
  await updateReport("report", { amount: 150 }, original.updatedAt)
  assert.equal(await balance(), 150)
  await assert.rejects(updateReport("report", { amount: 90 }, original.updatedAt), RoyaltyConflict)
  await assert.rejects(deleteReport("report", original.updatedAt), RoyaltyConflict)
  await updateReport("report", { amount: 1400.75 })

  const withdraw = () => createWithdrawalRequest(
    "artist", snapshotWithdrawalPayout(1300, "individual"), "sbp", "Test", "000"
  )
  await t.test("блокировка кабинета или потеря верификации не допускают новую заявку и выплату", async () => {
    const access = (disabled: boolean, kyc: string) => db.query(
      "UPDATE cabinet_users SET is_disabled = $1, kyc_status = $2 WHERE id = 'artist'", [disabled, kyc]
    )
    for (const [disabled, kyc] of [[false, "unverified"], [true, "verified"], [false, "rejected"]] as const) {
      await access(disabled, kyc)
      await assert.rejects(withdraw(), /активный кабинет/)
      await access(false, "verified")
      const held = await withdraw()
      await access(disabled, kyc)
      await assert.rejects(updateWithdrawalRequestStatus(held.id, "completed"), /активный кабинет/)
      const { rows } = await db.query<{ status: string }>("SELECT status FROM withdrawal_requests WHERE id = $1", [held.id])
      assert.equal(rows[0].status, "pending")
      assert.equal((await updateWithdrawalRequestStatus(held.id, "rejected"))?.status, "rejected")
      assert.equal(await balance(), 1400.75)
    }
    await access(false, "verified")
  })
  const request = await withdraw()
  await assert.rejects(withdraw(), RoyaltyConflict)
  await assert.rejects(deleteReport("report"), RoyaltyConflict)
  assert.equal((await transferRoyaltyToWallet({ userEmail: "artist@example.invalid", amount: 101 })).ok, false)
  assert.equal(await balance(), 1400.75)
  await db.exec(`CREATE TRIGGER rollback_withdrawal BEFORE INSERT ON cabinet_balance_transactions
    FOR EACH ROW EXECUTE FUNCTION refuse_change();`)
  await assert.rejects(updateWithdrawalRequestStatus(request.id, "completed"), /test rollback/)
  assert.equal(await balance(), 1400.75)
  await db.exec("DROP TRIGGER rollback_withdrawal ON cabinet_balance_transactions")
  assert.equal((await updateWithdrawalRequestStatus(request.id, "completed"))?.status, "completed")
  await updateWithdrawalRequestStatus(request.id, "completed")
  await assert.rejects(updateWithdrawalRequestStatus(request.id, "pending"), RoyaltyConflict)
  assert.equal(await balance(), 100.75)
  assert.equal((await db.query("SELECT id FROM cabinet_balance_transactions")).rows.length, 3)

  await db.exec(`INSERT INTO orders (id, status, order_type, created_at, paid_at, user_email, plan_id, total_amount)
    VALUES ('a','paid','subscription',NOW(),NOW(),'artist@example.invalid','start','390.00'),
           ('b','paid','subscription',NOW(),NOW()-interval '1 day','artist@example.invalid','start','390.00')`)
  const paid = await getPaidOrdersByEmail("artist@example.invalid")
  assert.equal(paid.sort((a,b) => a.paidAt!.localeCompare(b.paidAt!))[0].id, "b")
  assert.equal((await updateOrderStatus("a", "pending"))?.status, "paid")
  assert.equal((await updateOrderStatus("a", "failed"))?.status, "paid")

  const dueAt = new Date(Date.now() - 3 * 86400000).toISOString()
  await db.query(`UPDATE cabinet_users SET subscription_name = 'Start', autopay_enabled = TRUE, autopay_plan_id = 'start',
    autopay_period = 'month', autopay_periods_count = 1, autopay_next_charge_at = $1,
    tbank_rebill_id = 'test' WHERE id = 'artist'`, [dueAt])
  const period = {
    userId: "artist", userEmail: "artist@example.invalid", planId: "start",
    period: "month" as const, periodsCount: 1, totalAmount: "390.00", dueAt, rebillId: "test",
  }
  assert.equal(await claimRecurringSubscriptionOrder({ ...period, rebillId: "changed" }), null)
  const first = await claimRecurringSubscriptionOrder(period)
  assert.ok(first)
  assert.equal(await claimRecurringSubscriptionOrder(period), null)
  await updateOrderStatus(first, "failed")
  assert.equal(await claimRecurringSubscriptionOrder(period), null)

  await db.exec(`
    INSERT INTO cabinet_users(id, email, password_hash, created_at) VALUES ('fix', 'fix@example.invalid', '-', NOW());
    INSERT INTO orders (id, status, order_type, created_at, paid_at, user_email, tracks_count, total_amount, fix_fulfillment_state)
    VALUES ('ok', 'paid', 'fix_pack', NOW(), NOW(), 'fix@example.invalid', 5, '2500.00', 'pending_registration'),
           ('hold', 'paid', 'fix_pack', NOW(), NOW(), 'fix@example.invalid', 5, '2500.00', 'review');
  `)
  const packs = await getPaidFixPackOrdersByEmail("fix@example.invalid")
  assert.deepEqual(packs.map((order) => order.id), ["ok"])
  await applyFixPackCreditsOnRegister("fix", "fix@example.invalid", packs)
  await applyFixPackCreditsOnRegister("fix", "fix@example.invalid", packs)
  assert.equal((await getPaidFixPackOrdersByEmail("fix@example.invalid")).length, 0)
  const { rows } = await db.query<{ credits: number }>(
    "SELECT purchased_tracks_balance AS credits FROM cabinet_users WHERE id = 'fix'"
  )
  assert.equal(rows[0].credits, 5)

  await t.test("повтор заявки на услугу сохраняет номер и одну запись, поздняя заявка получает новый номер", async () => {
    const form = { author: "user", userId: "artist", serviceRequest: true, body: "Ротация на радио" } as const
    const saved = await appendSupportMessage(form)
    const again = await appendSupportMessage(form)
    assert.equal(again.reused, true)
    assert.equal(saved.message.id, again.message.id)
    const { rows } = await db.query<{ unread_for_admin: number }>(
      "SELECT unread_for_admin FROM support_threads WHERE user_id = 'artist'"
    )
    assert.equal(rows[0].unread_for_admin, 1)
    await db.query("UPDATE support_messages SET created_at = NOW() - INTERVAL '2 minutes' WHERE id = $1", [saved.message.id])
    assert.notEqual((await appendSupportMessage(form)).message.id, saved.message.id)
    assert.equal((await appendSupportMessage({ ...form, serviceRequest: false })).reused, false)
  })
})
