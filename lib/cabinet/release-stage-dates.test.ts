import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { closePool, getPool } from "../database"
import { getReleaseStageDates } from "./release-stage-dates"

test("Даты этапов из версий и последующих изменений статуса", async t => {
  const saved = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create()
  t.after(async () => {
    await closePool()
    await db.close()
    process.env = saved
  })
  t.mock.method(getPool(), "query", (sql: string, values: unknown[] = []) => db.query(sql, values))
  await db.exec(`
    CREATE TABLE releases(id TEXT PRIMARY KEY, status TEXT NOT NULL, user_id TEXT DEFAULT 'owner');
    CREATE TABLE tracks(id TEXT PRIMARY KEY, status TEXT NOT NULL, release_id TEXT, user_id TEXT DEFAULT 'owner');
    INSERT INTO releases VALUES ('one','sent_to_platforms'), ('two','released');
    INSERT INTO tracks VALUES ('first','on_moderation',NULL), ('second','on_moderation','missing');
  `)
  await db.exec(readFileSync("migrations/022_release_entity_versions.sql", "utf8"))
  await db.exec(`
    INSERT INTO release_entity_versions(id,release_id,version_no,reason,note,snapshot_json,created_at)
    SELECT n::text, rel, n, reason, note,
           CASE WHEN status IS NULL THEN '{' ELSE json_build_object('release',json_build_object('status',status))::text END,
           '2026-01-01T10:00:00Z'::timestamptz + n * INTERVAL '1 hour'
    FROM (VALUES
      (1,'one','submit_moderation',NULL,'on_moderation'),
      (2,'one','user_recall_to_draft',NULL,'on_moderation'),
      (3,'one','resubmit_after_revision',NULL,'on_moderation'),
      (4,'one','admin_status_change','status→sent_to_platforms; note: ok','sent_to_platforms'),
      (5,'one','admin_status_change','note: cleared','sent_to_platforms'),
      (6,'one','admin_status_change','status→sent_to_platforms; note: ok','sent_to_platforms'),
      (7,'two','admin_status_change','status→approved_by_platforms; note: ok','approved_by_platforms'),
      (8,'two','manual',NULL,NULL),
      (9,'two','admin_status_change','status→released','released')
    ) AS sample(n,rel,reason,note,status);
  `)
  await db.exec(readFileSync("migrations/066_release_status_events.sql", "utf8"))
  const dates = (status: string) => getReleaseStageDates({ id: "one", status }, [])
  const history = { on_moderation: "2026-01-01T13:00:00.000Z", sent_to_platforms: "2026-01-01T14:00:00.000Z" }
  assert.deepEqual(await dates("sent_to_platforms"), history)
  assert.deepEqual(await getReleaseStageDates({ id: "two", status: "released" }, []), {
    released: "2026-01-01T19:00:00.000Z",
  })

  await db.exec(`
    DELETE FROM release_entity_versions;
    UPDATE releases SET status = status;
    INSERT INTO tracks VALUES ('linked','sent_to_platforms','one');
    UPDATE tracks SET status = 'released' WHERE id = 'linked';
    BEGIN;
    UPDATE releases SET status = 'approved_by_platforms' WHERE id = 'one';
    ROLLBACK;
  `)
  assert.deepEqual(await dates("sent_to_platforms"), history)
  assert.equal((await db.query("SELECT id FROM release_status_events")).rows.length, 5)
  await db.exec("UPDATE releases SET status = 'released' WHERE id = 'one'")
  const released = await dates("released")
  assert.ok(released.released)
  assert.deepEqual(released, { ...history, released: released.released })
  await db.exec(`
    UPDATE releases SET status = 'draft' WHERE id = 'one';
    UPDATE releases SET status = 'on_moderation' WHERE id = 'one';
  `)
  const resubmitted = await dates("on_moderation")
  assert.ok(resubmitted.on_moderation)
  assert.deepEqual(Object.keys(resubmitted), ["on_moderation"])
  assert.notEqual(resubmitted.on_moderation, history.on_moderation)

  const first = { id: "first", status: "sent_to_platforms" }
  const second = { id: "second", status: "sent_to_platforms" }
  await db.exec("UPDATE tracks SET status = 'sent_to_platforms' WHERE id = 'first'")
  assert.deepEqual(await getReleaseStageDates(null, [first, second]), {})
  await db.exec("UPDATE tracks SET status = 'sent_to_platforms' WHERE id = 'second'")
  const secondDates = await getReleaseStageDates(null, [second])
  assert.ok(secondDates.sent_to_platforms)
  assert.deepEqual(await getReleaseStageDates(null, [second, first]), secondDates)
  await db.exec("DELETE FROM tracks; DELETE FROM releases;")
  assert.equal((await db.query("SELECT id FROM release_status_events")).rows.length, 0)
})
