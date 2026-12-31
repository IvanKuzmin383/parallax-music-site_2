import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { closePool, getPool } from "../database"
import { recordPaymentSignal } from "./payment-signal"
import { readBoundedPaymentHealth, readPaymentHealth } from "./payments"

test("наблюдение за платежами в изолированной БД", async (t) => {
  const previous = process.env.DATABASE_URL
  process.env.DATABASE_URL = "postgresql://test@127.0.0.1:1/isolated"
  const db = new PGlite({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    if (previous === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = previous
    await db.close()
  })
  const run = (sql: string, values: unknown[] = []) => db.query(sql, values)
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  const migrate = async (id: string) => db.exec(await readFile(`migrations/${id}.sql`, "utf8"))
  for (const id of [
    "001_initial_schema", "003_releases", "023_wallet_balance", "028_publicka_and_video_clips",
    "034_smartlinks_standalone",
    "049_wallet_operation_keys", "050_subscription_renewal_period", "052_fix_fulfillment",
  ]) await migrate(id)

  await db.exec(`
    INSERT INTO orders (id, order_type, status, created_at, paid_at, total_amount) VALUES
      ('old-failed', 'subscription', 'failed', NOW(), NULL, '100'),
      ('late', 'subscription', 'pending', NOW() - INTERVAL '2 days', NULL, '100'),
      ('old-fix', 'fix_pack', 'paid', NOW() - INTERVAL '1 year', NOW() - INTERVAL '1 year', '100'),
      ('old-service', 'ai_cover', 'paid', NOW() - INTERVAL '1 year', NOW() - INTERVAL '1 year', '100')
  `)
  await migrate("058_order_status_time")
  const health = () => readPaymentHealth(60, 10)
  const clear = { failed: 0, pending: 0, unfulfilled: 0 }
  assert.deepEqual(await health(), clear)

  await t.test("ограничение времени выборки не сохраняется вне транзакции", async () => {
    const before = (await db.query("SHOW statement_timeout")).rows
    assert.deepEqual(await readBoundedPaymentHealth(60, 10), clear)
    assert.deepEqual((await db.query("SHOW statement_timeout")).rows, before)
  })

  async function scenario(name: string, check: () => Promise<void>) {
    await t.test(name, async () => {
      await db.exec("BEGIN")
      try {
        await check()
      } finally {
        await db.exec("ROLLBACK")
      }
    })
  }

  await scenario("новый и поздний отказ видны, повтор не продлевает окно, успех снимает отказ", async () => {
    await db.exec(`
      INSERT INTO orders (id, order_type, status, created_at, total_amount)
        VALUES ('new', 'fix_pack', 'failed', NOW(), '100');
      UPDATE orders SET status = 'failed' WHERE id = 'late';
      UPDATE orders SET status = 'failed' WHERE id = 'old-failed';
    `)
    assert.deepEqual(await health(), { ...clear, failed: 2 })
    await db.exec(`
      UPDATE orders SET status_changed_at = NOW() - INTERVAL '16 minutes' WHERE id = 'late';
      UPDATE orders SET status = 'failed' WHERE id = 'late';
      UPDATE orders SET status = 'paid', paid_at = NOW() WHERE id = 'new';
    `)
    assert.deepEqual(await health(), clear)
  })

  await scenario("отказы банка без смены статуса и со сменой учитываются по одному разу", async () => {
    await db.exec(`
      INSERT INTO orders (id, order_type, status, total_amount, created_at, is_recurring_renewal) VALUES
        ('init', 'wallet_topup', 'pending', '100', NOW() - INTERVAL '2 hours', false),
        ('renew', 'subscription', 'pending', '100', NOW() - INTERVAL '2 hours', true);
      UPDATE orders SET status = 'failed' WHERE id = 'late';
    `)
    for (const id of ["unknown", "init", "renew", "late"]) await recordPaymentSignal(id, "failed")
    assert.deepEqual(await health(), { ...clear, failed: 3 })
    assert.equal((await db.query("SELECT order_id FROM payment_health")).rows.length, 3)
    await db.exec(`
      UPDATE orders SET status = 'paid', paid_at = NOW() WHERE id = 'late';
      UPDATE payment_health SET failed_at = NOW() - INTERVAL '16 minutes' WHERE order_id IN ('init', 'renew');
    `)
    await recordPaymentSignal("init", "failed")
    await recordPaymentSignal("renew", "failed")
    assert.deepEqual(await health(), { ...clear, pending: 1 })
    await db.exec("DELETE FROM orders WHERE id = 'init'")
    assert.equal((await db.query("SELECT order_id FROM payment_health WHERE order_id = 'init'")).rows.length, 0)
  })

  await scenario("первое подтверждение начинает срок сверки и имеет приоритет над отказом", async () => {
    await db.exec(`
      INSERT INTO orders (id, order_type, status, total_amount, created_at)
        VALUES ('bank', 'tracks_topup', 'pending', '100', NOW() - INTERVAL '2 hours');
      UPDATE orders SET status = 'failed' WHERE id = 'late';
    `)
    await recordPaymentSignal("bank", "failed")
    await recordPaymentSignal("bank", "confirmed")
    await recordPaymentSignal("late", "confirmed")
    await recordPaymentSignal("late", "failed")
    assert.deepEqual(await health(), clear)
    await db.exec(`
      UPDATE payment_health SET confirmed_at = NOW() - INTERVAL '3 days';
      UPDATE orders SET subscription_fulfillment_started_at = NOW() - INTERVAL '2 days' WHERE id = 'late';
    `)
    await recordPaymentSignal("bank", "confirmed")
    assert.deepEqual(await health(), { ...clear, unfulfilled: 2 })
    await db.exec("UPDATE orders SET status = 'paid', paid_at = NOW() WHERE id IN ('bank', 'late')")
    assert.deepEqual(await health(), clear)
  })

  await t.test("ошибка и зависание записи не прерывают оплату и не попадают в журнал с данными", { timeout: 5000 }, async (probe) => {
    const logs = probe.mock.method(console, "error", () => {})
    let stalled = false
    probe.mock.method(getPool(), "query", async () => {
      if (stalled) return new Promise<never>(() => {})
      throw new Error("unavailable test database")
    })
    await recordPaymentSignal("late", "failed")
    stalled = true
    await recordPaymentSignal("late", "confirmed")
    assert.deepEqual(logs.mock.calls.map(call => call.arguments), [
      ["[payment-health] signal unavailable"], ["[payment-health] signal unavailable"],
    ])
  })

  await scenario("брошенный счёт выходит из окна, автопродление и начатая выдача остаются", async () => {
    await db.exec(`
      INSERT INTO orders (id, order_type, status, total_amount, created_at, is_recurring_renewal, subscription_fulfillment_started_at) VALUES
        ('fresh', 'fix_pack', 'pending', '100', NOW() - INTERVAL '30 minutes', false, NULL),
        ('waiting', 'subscription', 'pending', '100', NOW() - INTERVAL '2 hours', false, NULL),
        ('renew', 'subscription', 'pending', '100', NOW() - INTERVAL '7 days', true, NULL),
        ('started', 'subscription', 'pending', '100', NOW() - INTERVAL '3 days', false, NOW() - INTERVAL '2 days'),
        ('current', 'subscription', 'pending', '100', NOW() - INTERVAL '2 hours', false, NOW() - INTERVAL '5 minutes')
    `)
    assert.deepEqual(await health(), { ...clear, pending: 2, unfulfilled: 1 })
    assert.deepEqual(await readPaymentHealth(180, 2), { ...clear, pending: 1, unfulfilled: 2 })
  })

  await scenario("ожидание регистрации, выданный Fix и ручная работа не требуют сверки", async () => {
    await db.exec(`
      INSERT INTO orders (id, order_type, status, total_amount, created_at, paid_at, fix_fulfillment_state)
      SELECT id, kind, 'paid', '100', NOW() - INTERVAL '4 days', NOW() - INTERVAL '3 days', state
      FROM (VALUES
        ('guest', 'subscription', NULL), ('deferred', 'fix_pack', 'pending_registration'),
        ('ok', 'fix_pack', 'granted'), ('review', 'fix_pack', 'review'),
        ('new', 'ai_cover', NULL), ('in_progress', 'vertical_video', NULL), ('done', 'track_cover', NULL),
        ('missing', 'upload_addon_bundle', NULL)
      ) AS cases(id, kind, state);
      INSERT INTO service_fulfillments (order_id, fulfillment_status, created_at, updated_at)
        SELECT id, id, NOW(), NOW() FROM orders WHERE id IN ('new', 'in_progress', 'done');
      INSERT INTO wallet_order_fulfillments (order_id, user_id, state, created_at)
        VALUES ('review', 'u', 'review', NOW() - INTERVAL '3 days');
    `)
    // Для review одновременно есть два сигнала, но это один заказ.
    assert.deepEqual(await health(), { ...clear, unfulfilled: 2 })
    await db.exec(`
      INSERT INTO service_fulfillments VALUES ('missing', 'new', NOW(), NOW());
      UPDATE orders SET fix_fulfillment_state = 'granted' WHERE id = 'review';
      UPDATE wallet_order_fulfillments SET state = 'completed' WHERE order_id = 'review';
    `)
    assert.deepEqual(await health(), clear)
  })

  await scenario("проверяем клипы и размещения по заказу и владельцу, даже когда в очереди всё готово", async () => {
    await db.exec(`
      INSERT INTO orders (id, order_type, status, total_amount, created_at, paid_at, user_id)
        SELECT id, id, 'paid', '100', NOW(), NOW() - INTERVAL '1 hour', 'owner'
        FROM (VALUES ('music_video'), ('business_music')) AS cases(id);
      INSERT INTO service_fulfillments (order_id, fulfillment_status, created_at, updated_at)
        SELECT id, 'done', NOW(), NOW() FROM orders WHERE id IN ('music_video', 'business_music');
      INSERT INTO video_clips (id, order_id, user_id, title, artist, created_at, updated_at)
        VALUES ('clip', 'music_video', 'other', 'Clip', 'Artist', NOW(), NOW());
    `)
    assert.deepEqual(await health(), { ...clear, unfulfilled: 2 })
    await db.exec(`
      UPDATE video_clips SET user_id = 'owner' WHERE id = 'clip';
      INSERT INTO publicka_placements (id, order_id, user_id, title, artist, created_at, updated_at)
        VALUES ('one', 'business_music', 'owner', 'Title', 'Artist', NOW(), NOW()),
               ('two', 'business_music', 'other', 'Title', 'Artist', NOW(), NOW());
    `)
    assert.deepEqual(await health(), { ...clear, unfulfilled: 1 })
    await db.exec("DELETE FROM publicka_placements WHERE id = 'two'")
    assert.deepEqual(await health(), clear)
  })

  await scenario("списания учитываются по времени выдачи, включая старый формат журнала", async () => {
    await db.exec(`
      INSERT INTO orders (id, order_type, status, total_amount, created_at, user_id)
        SELECT id, 'tracks_topup', 'pending', '100', NOW() - INTERVAL '2 hours', 'u'
        FROM (VALUES ('held'), ('new-task'), ('legacy')) AS cases(id);
      INSERT INTO wallet_order_fulfillments (order_id, user_id, state, created_at) VALUES
        ('held', 'u', 'pending', NOW() - INTERVAL '11 minutes'),
        ('new-task', 'u', 'pending', NOW());
      INSERT INTO cabinet_balance_transactions (id, user_id, type, amount, wallet_delta, note, created_at)
        VALUES ('debit', 'u', 'service_payment', 100, -100, 'Оплата услуги с баланса (заказ legacy)', NOW() - INTERVAL '2 hours');
    `)
    assert.deepEqual(await health(), { ...clear, unfulfilled: 2 })
    assert.deepEqual(await readPaymentHealth(60, 30), { ...clear, unfulfilled: 1 })
  })

  await scenario("пополнения сверяются по пользователю, ключу и точной старой записи", async () => {
    await db.exec(`
      INSERT INTO orders (id, order_type, status, total_amount, created_at, paid_at, user_id)
        SELECT id, 'wallet_topup', 'paid', '100', NOW() - INTERVAL '2 days', NOW() - INTERVAL '1 day', 'u'
        FROM (VALUES ('keyed'), ('legacy'), ('missing'), ('recent')) AS cases(id);
      UPDATE orders SET paid_at = NOW() WHERE id = 'recent';
      INSERT INTO cabinet_balance_transactions (id, user_id, type, amount, wallet_delta, operation_key, note, created_at) VALUES
        ('a', 'u', 'topup', 100, 100, 'keyed', NULL, NOW()),
        ('b', 'u', 'topup', 100, 100, NULL, 'Пополнение баланса (заказ legacy)', NOW()),
        ('c', 'u', 'topup', 100, 100, NULL, 'Пополнение баланса (заказ missing-extra)', NOW()),
        ('d', 'other', 'topup', 100, 100, 'missing', NULL, NOW());
    `)
    assert.deepEqual(await health(), { ...clear, unfulfilled: 1 })
  })

  await scenario("истёкший и удалённый смартлинки отличаются от неактивированного", async () => {
    await db.exec(`
      INSERT INTO orders (id, order_type, status, total_amount, created_at, paid_at, release_id)
        SELECT id, 'tools_smartlink', 'paid', '100', NOW() - INTERVAL '1 year', NOW() - INTERVAL '1 year', id
        FROM (VALUES ('expired'), ('deleted'), ('draft')) AS cases(id);
      INSERT INTO smartlinks (id, user_id, slug, paid_until) VALUES
        ('expired', 'u', 'expired', NOW() - INTERVAL '1 day'), ('draft', 'u', 'draft', NULL);
    `)
    assert.deepEqual(await health(), { ...clear, unfulfilled: 1 })
  })
})
