import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import { closePool, getPool } from "./database"
import { applyMigrations } from "./db"
import { createSession, destroySession, ADMIN_SESSION_COOKIE } from "./auth"

test("Stage conversion rules follow first payment, KYC, release and refund", async t => {
  const db = await PGlite.create()
  t.after(() => db.close())
  await db.exec(`
    CREATE TABLE orders(id text PRIMARY KEY, user_id text, user_email text, order_type text,
      status text DEFAULT 'paid', payment_id text, paid_at timestamptz DEFAULT clock_timestamp(),
      is_recurring_renewal boolean DEFAULT false, plan_id text, fix_fulfillment_state text, total_amount text DEFAULT '390.00');
    CREATE TABLE cabinet_users(id text PRIMARY KEY, email text, kyc_status text, kyc_verified_at timestamptz);
    CREATE TABLE cabinet_user_deletions(email text, deleted_at timestamptz);
    CREATE TABLE cabinet_kyc_applications(user_id text, submitted_at timestamptz);
    CREATE TABLE releases(id text, user_id text);
    CREATE TABLE tracks(id text, user_id text);
    CREATE TABLE release_status_events(release_id text, status text, changed_at timestamptz, track_id text);
    INSERT INTO cabinet_users VALUES ('a','a@test','pending',null),('b','b@test','pending',null),
      ('c','c@test','verified',now());
  `)
  await db.exec(readFileSync("migrations/070_stage_conversion_rules.sql", "utf8"))
  const plans = async () => (await db.query<{ plan: string }>(
    "SELECT plan FROM stage_conversion_candidates ORDER BY user_id"
  )).rows.map(row => row.plan)
  await db.exec(`
    UPDATE stage_conversion_rules SET effective_at='2026-01-01';
    INSERT INTO orders(id,user_email,order_type,payment_id,plan_id,paid_at)
      VALUES ('1','A@test','subscription','p','start','2026-01-02');
    INSERT INTO stage_conversion_rules(milestone,effective_at) VALUES ('submitted','2026-01-03');
    INSERT INTO orders(id,user_id,order_type,plan_id,paid_at)
      VALUES ('2','a','subscription','label','2026-01-04'),('3','b','subscription','pro','2026-01-04');
    INSERT INTO cabinet_kyc_applications VALUES ('a',now()),('b',now()),('b',now());
  `)
  assert.deepEqual(await plans(), ["pro"])
  await db.exec(`
    UPDATE cabinet_users SET kyc_status='verified',kyc_verified_at=now() WHERE id='a';
    INSERT INTO stage_conversion_rules(milestone,effective_at) VALUES ('moderation','2026-01-05');
    INSERT INTO orders(id,user_id,order_type,fix_fulfillment_state) VALUES ('4','c','fix_pack','granted');
  `)
  assert.deepEqual(await plans(), ["start", "pro"])
  await db.exec(`
    INSERT INTO releases VALUES ('r','C@test');
    INSERT INTO release_status_events VALUES ('r','on_moderation',clock_timestamp()),
      ('r','on_moderation',clock_timestamp());
    INSERT INTO stage_conversion_refunds VALUES ('1','p');
  `)
  assert.deepEqual(await plans(), ["pro", "fix"])
  await db.exec(`
    DELETE FROM releases;
    INSERT INTO tracks VALUES ('legacy','c@test');
    INSERT INTO release_status_events VALUES (NULL,'on_moderation',clock_timestamp(),'legacy');
  `)
  assert.deepEqual(await plans(), ["pro", "fix"])
})

test("От заказа до Метрики на radioy.ru", async t => {
  const saved = process.env
  process.env = {
    NODE_ENV: "test",
    NEXT_PUBLIC_SITE_URL: "https://radioy.ru",
    NEXT_PUBLIC_YANDEX_METRIKA_ID: "123",
    STAGE_METRIKA_COUNTER_ID: "123",
    STAGE_METRIKA_TOKEN: "sample-secret",
    DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    CRON_SECRET: "fixture",
    TBANK_PASSWORD: "test-password",
    TBANK_TERMINAL_KEY: "test-terminal",
  }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    await db.close()
    process.env = saved
  })
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  await applyMigrations()
  const { saveStageIdentifiers } = await import("./stage-conversions")
  const { recordStageVisit } = await import("./stage-conversion-visit")
  const { POST: cron } = await import("../app/api/cron/stage-conversions/route")
  const { GET: admin } = await import("../app/api/admin/stage-conversions/route")
  const session = createSession()
  t.after(() => destroySession(session))
  const url = "https://radioy.ru/api/cron/stage-conversions"
  const drain = () => cron(new Request(url, { method: "POST", headers: { authorization: "Bearer fixture" } }))
  const due = () => db.exec("UPDATE stage_conversion_outbox SET available_at=now()")
  const statuses = async () => (await db.query("SELECT order_id,state FROM stage_conversion_outbox ORDER BY order_id")).rows
  const writes: string[] = []
  const cookies: string[] = []
  const original = Object.getOwnPropertyDescriptor(globalThis, "document")
  Object.defineProperty(globalThis, "document", {
    configurable: true, value: { set cookie(value: string) { cookies.push(value.split(";")[0]) } },
  })
  try {
    saveStageIdentifiers("123", "9843210", (_, action, cb) => {
      assert.equal(action, "getClientID")
      cb("12345678901234567890")
    })
    saveStageIdentifiers("123", "bad,click", (_, __, cb) => cb("bad;id"))
  } finally {
    if (original) Object.defineProperty(globalThis, "document", original)
    else Reflect.deleteProperty(globalThis, "document")
  }
  assert.deepEqual(cookies, ["pm_yclid_123=9843210", "pm_client_123=12345678901234567890"])
  const visit = (id: string, cookie = cookies.join("; ")) =>
    recordStageVisit(new NextRequest("https://radioy.ru/api/payments/create", { headers: { cookie } }), id)
  let domain = "other.invalid"
  let mode = "upload"
  let marker = ""
  const apiCalls: string[] = []
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    apiCalls.push(input)
    if (init.method === "GET") {
      if (input.endsWith("/uploading/100")) {
        return Response.json({ uploading: { id: 100, status: "PROCESSED", line_quantity: 1 } })
      }
      if (input.endsWith("/uploadings")) {
        return Response.json({ uploadings: [{ id: 111, status: "PROCESSED", comment: marker }] })
      }
      return Response.json({ counter: { id: 123, site2: { site: domain } } })
    }
    marker = new URL(input).searchParams.get("comment") ?? ""
    const file = (init.body as FormData).get("file") as Blob
    writes.push(await file.text())
    if (mode === "lost") throw new Error("transport")
    if (mode === "busy") return new Response(null, { status: 429 })
    return Response.json({ uploading: { id: 100, status: "UPLOADED" } })
  })
  await db.exec(`
    INSERT INTO cabinet_users(id,email,password_hash,created_at,kyc_status)
      SELECT id, id || '@example.invalid','-',now(),'pending' FROM (VALUES ('a'),('b'),('c'),('d')) u(id);
    INSERT INTO orders(id,user_id,order_type,status,payment_id,total_amount,created_at,paid_at,plan_id)
      SELECT id,id,'subscription','paid','payment-' || id,'390.00',now(),clock_timestamp(),'start'
      FROM (VALUES ('a'),('b'),('c'),('d')) u(id);
    UPDATE orders SET order_type='fix_pack',fix_fulfillment_state='granted',total_amount='500.00' WHERE id='b';
  `)
  assert.equal((await cron(new Request(url))).status, 401)
  assert.equal((await admin(new NextRequest(url))).status, 401)
  delete process.env.STAGE_METRIKA_TOKEN
  await visit("d")
  assert.equal((await (await drain()).json()).enabled, false)
  process.env.STAGE_METRIKA_TOKEN = "sample-secret"
  process.env.STAGE_METRIKA_COUNTER_ID = "456"
  assert.equal((await (await drain()).json()).enabled, false)
  process.env.STAGE_METRIKA_COUNTER_ID = "123"
  await visit("a")
  await visit("a", "pm_client_123=444")
  await visit("b", cookies[0])
  await visit("c")
  await visit("d", "pm_client_123=wrong")
  await drain()
  assert.equal(apiCalls.length, 0)
  await db.exec("UPDATE cabinet_users SET kyc_status='verified',kyc_verified_at=clock_timestamp() WHERE id IN ('a','d')")
  assert.equal((await drain()).status, 503)
  assert.equal(writes.length, 0)
  domain = "radioy.ru"
  await due()
  await Promise.all([drain(), drain()])
  assert.equal(writes.length, 1)
  assert.match(writes[0], /^ClientId,Yclid,Target,DateTime,Price,Currency\r\n12345678901234567890,9843210,activation_start,\d+,390\.00,RUB\r\n$/)
  assert.deepEqual(await statuses(), [{ order_id: "a", state: "uploaded" }])
  await due()
  await drain()
  assert.deepEqual(await statuses(), [{ order_id: "a", state: "processed" }])
  mode = "lost"
  await db.exec("UPDATE cabinet_users SET kyc_status='verified',kyc_verified_at=clock_timestamp() WHERE id='b'")
  await drain()
  assert.match(writes[1], /9843210,activation_fix,\d+,500\.00,RUB/)
  assert.match(marker, /^[a-f0-9]{32}$/)
  await due()
  await drain()
  assert.equal(writes.length, 2)
  assert.deepEqual((await statuses())[1], { order_id: "b", state: "processed" })
  mode = "busy"
  await db.exec("UPDATE cabinet_users SET kyc_status='verified',kyc_verified_at=clock_timestamp() WHERE id='c'")
  await drain()
  await due()
  await drain()
  assert.equal(writes.length, 4)
  assert.equal(writes[2], writes[3])
  const { POST: webhook } = await import("../app/api/payments/tbank/webhook/route")
  const { buildTbankToken } = await import("./tbank-acquiring")
  const fields = {
    TerminalKey: "test-terminal", OrderId: "c", PaymentId: "payment-c",
    Amount: 100, Status: "PARTIAL_REFUNDED", Success: true,
  }
  const body = JSON.stringify({ ...fields, Token: buildTbankToken(fields, "test-password") })
  assert.equal((await webhook(new NextRequest(url, { method: "POST", body }))).status, 200)
  await due()
  await drain()
  assert.equal(writes.length, 4)
  assert.deepEqual((await statuses())[2], { order_id: "c", state: "cancelled" })
  const report = await admin(new NextRequest(url, { headers: { cookie: ADMIN_SESSION_COOKIE + "=" + session } }))
  assert.equal(report.status, 200)
  const json = await report.json()
  assert.equal(json.journal.length, 3)
  assert.doesNotMatch(JSON.stringify(json), /12345678901234567890|9843210|sample-secret|example\.invalid/)
  mode = "upload"
  await db.exec(`
    INSERT INTO cabinet_users(id,email,password_hash,created_at,kyc_status,kyc_verified_at)
      SELECT id,id || '@example.invalid','-',now(),'verified',now()
      FROM (VALUES ('medium'),('pro'),('label'),('auto'),('repeat')) u(id);
    INSERT INTO orders(id,user_id,order_type,status,payment_id,total_amount,created_at,paid_at,plan_id,is_recurring_renewal)
      SELECT id,id,'subscription','paid','payment-' || id,'990.00',now(),clock_timestamp(),
        CASE WHEN id IN ('auto','repeat') THEN 'pro' ELSE id END, id='auto'
      FROM (VALUES ('medium'),('pro'),('label'),('auto'),('repeat')) u(id);
    INSERT INTO orders(id,user_id,order_type,status,total_amount,created_at,paid_at,plan_id)
      VALUES ('prior','repeat','subscription','paid','390.00',now(),now()-interval '1 day','start');
  `)
  for (const id of ["medium", "pro", "label", "auto", "repeat"]) await visit(id)
  await drain()
  assert.deepEqual(writes.slice(4).map(csv => csv.split("\r\n")[1].split(",")[2]).sort(),
    ["activation_label", "activation_medium", "activation_pro"])
  assert.ok(apiCalls.every(call => call.startsWith("https://api-metrika.yandex.net/management/v1/counter/123")))
})
