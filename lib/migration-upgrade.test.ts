import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { Socket } from "node:net"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { closePool, getPool } from "./database"
import { applyMigrations, initDatabase } from "./db"

test("verify читает только журнал, а миграции и повтор CLI выполняет владелец схемы", async t => {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated", DB_MIGRATION_MODE: "verify" }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    await db.close()
    process.env = saved
  })
  const sockets = t.mock.method(Socket.prototype, "connect", () => assert.fail("Сеть в тесте отключена"))
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  const pool = getPool()
  const reads = t.mock.method(pool, "query", run)
  const transactions = t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))

  await assert.rejects(initDatabase(), { code: "42P01" })
  assert.equal(transactions.mock.callCount(), 0)
  process.env.DB_MIGRATION_MODE = "invalid"
  await assert.rejects(initDatabase(), /Invalid DB_MIGRATION_MODE/)
  assert.equal(reads.mock.callCount(), 1)
  process.env.DB_MIGRATION_MODE = "verify"
  await applyMigrations()
  // Запись 013 из main не заменяет другую миграцию с тем же номером.
  await db.exec(`INSERT INTO schema_migrations(id) VALUES ('013_album_smartlink');
    DELETE FROM schema_migrations WHERE id='013_has_explicit_language';
    CREATE ROLE parallax_rehearsal NOLOGIN;
    CREATE ROLE parallax_runtime LOGIN;
    REVOKE CREATE ON SCHEMA public FROM PUBLIC`)
  const grants = await readFile("docs/runtime-grants.example.sql", "utf8")
  await db.exec(grants)
  await db.exec("SET ROLE parallax_rehearsal")
  const before = transactions.mock.callCount()
  await assert.rejects(initDatabase(), /Run db:migrate before starting: 013_has_explicit_language\.sql/)
  assert.equal(transactions.mock.callCount(), before)
  await db.exec("RESET ROLE")

  await applyMigrations()
  const history = () => db.query("SELECT id, applied_at::text FROM schema_migrations ORDER BY id").then(r => r.rows)
  const upgraded = await history()
  await applyMigrations()
  assert.deepEqual(await history(), upgraded)
  await db.exec(grants)
  const production = await readFile("deploy/production/runtime-grants.sql", "utf8")
  const rejectGrants = async (script: string, reason: RegExp) => {
    await assert.rejects(db.exec(script), reason)
    await db.exec("ROLLBACK")
  }
  // PGlite lives in memory and names its database postgres. Keep the target guard in the shipped SQL.
  await rejectGrants(production, /Unexpected database/)
  const local = production.replaceAll("parallax_prod", "postgres")
  for (const [access, reason] of [
    ["CREATE ON SCHEMA public", /restricted runtime login/],
    ["parallax_rehearsal", /restricted runtime login/],
    ["UPDATE (id) ON schema_migrations", /migration journal/],
    ["SELECT ON stage_conversion_candidates", /stage conversion/],
    ["UPDATE (reason) ON tbank_payment_reviews", /payment review/],
  ] as const) {
    await db.exec(`GRANT ${access} TO parallax_runtime`)
    await rejectGrants(local, reason)
    await db.exec(`REVOKE ${access} FROM parallax_runtime`)
  }
  await db.exec(local)
  await db.exec(local)
  // Compare tables, sequences and per-column grants to the independent rehearsal allowlist.
  const permissions = async (role: string) => (await db.query(`
    SELECT c.relname, a.attname, p.privilege_type, p.is_grantable
    FROM pg_class c JOIN pg_attribute a ON c.oid = a.attrelid AND a.attacl IS NOT NULL
    CROSS JOIN LATERAL aclexplode(a.attacl) p
    WHERE c.relnamespace = 'public'::regnamespace AND p.grantee = $1::regrole
    UNION ALL
    SELECT c.relname, NULL, p.privilege_type, p.is_grantable
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) p
    WHERE c.relnamespace = 'public'::regnamespace AND p.grantee = $1::regrole
    ORDER BY 1, 2, 3, 4`, [role])).rows
  assert.deepEqual(await permissions("parallax_runtime"), await permissions("parallax_rehearsal"))
  await db.exec("SET ROLE parallax_runtime")
  const connections = transactions.mock.callCount()
  await Promise.all([initDatabase(), initDatabase()])
  assert.equal(transactions.mock.callCount(), connections)
  assert.equal(reads.mock.callCount(), 3)
  for (const call of reads.mock.calls) assert.equal(call.arguments[0], "SELECT id FROM public.schema_migrations")
  await assert.rejects(db.exec("CREATE TABLE public.forbidden (id text)"), { code: "42501" })
  await assert.rejects(db.exec("INSERT INTO schema_migrations(id) VALUES ('forbidden')"), { code: "42501" })
  await assert.rejects(db.exec("UPDATE schema_migrations SET id=id"), { code: "42501" })
  await assert.rejects(db.exec("DELETE FROM schema_migrations"), { code: "42501" })
  await assert.rejects(db.exec("UPDATE tbank_payment_reviews SET reason='other'"), { code: "42501" })
  await assert.rejects(db.exec("SELECT * FROM stage_conversion_candidates"), { code: "42501" })
  await assert.rejects(db.exec("DELETE FROM cabinet_balance_transactions"), { code: "42501" })

  await db.exec(`INSERT INTO cabinet_users(id,email,password_hash,created_at,primary_artist_slot_id)
      VALUES ('fixture','artist@example.invalid','-',NOW(),'slot');
    INSERT INTO releases(id,user_id,kind,created_at,updated_at)
      VALUES ('fixture','artist@example.invalid','single',NOW(),NOW());
    INSERT INTO wallet_checkout_requests(user_id,request_id,fingerprint)
      VALUES ('fixture','00000000-0000-4000-8000-000000000001','fixture');
    UPDATE wallet_checkout_requests SET order_id='order' WHERE user_id='fixture';
    INSERT INTO wallet_checkout_requests(user_id,request_id,fingerprint)
      VALUES ('fixture','00000000-0000-4000-8000-000000000002','preparation');
    DELETE FROM wallet_checkout_requests WHERE user_id='fixture' AND order_id IS NULL;
    INSERT INTO email_verification_sends(id,email) VALUES ('fixture','artist@example.invalid');
    INSERT INTO smartlink_events(smartlink_key,slug,event_type) VALUES ('fixture','fixture','view');
    INSERT INTO tbank_payment_reviews(order_id,payment_id,bank_status,amount_kopecks,reason)
      VALUES ('order','fixture','REFUNDED',50000,'refund');
    UPDATE tbank_payment_reviews SET deliveries=deliveries+1, last_seen_at=NOW() WHERE order_id='order';
    SELECT nextval('cron_health_run_seq')`)
  assert.deepEqual((await db.query("SELECT release_id FROM release_status_events")).rows, [{ release_id: "fixture" }])
  assert.deepEqual((await db.query("SELECT order_id FROM wallet_checkout_requests WHERE user_id='fixture'")).rows,
    [{ order_id: "order" }])
  assert.deepEqual(await history(), upgraded)
  assert.equal(sockets.mock.callCount(), 0)
})
