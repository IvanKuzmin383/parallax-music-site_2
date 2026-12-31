import test from "node:test"
import assert from "node:assert/strict"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { applyMigrations } from "./db"
import { getPool, closePool, query, queryOne, execute } from "./database"
import { remindExpiringUploadDrafts, expireOverdueUploadDrafts } from "./upload-drafts"
import { drainNotifications, enqueueNotifications, queueEmail } from "./notification-outbox"
import { listCabinetNotifications, countUnreadCabinetNotifications, tryNotifyReleaseModeration } from "./cabinet-notifications"
import { ARTIST_ACCESS_SLUG } from "./artist-access"
import { POST as cron } from "../app/api/cron/notifications/route"

test("колокольчик, настройки канала и повторная доставка на изолированной БД", async (t) => {
  const saved = { ...process.env }
  process.env.DATABASE_URL = "postgresql://test@127.0.0.1:1/isolated"
  process.env.TELEGRAM_USER_BOT_TOKEN = "test"
  process.env.TELEGRAM_USER_BOT_USERNAME = "test"
  process.env.RESEND_API_KEY = "test"
  process.env.CRON_SECRET = "test"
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
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  let attempts = 0
  const artistMessages: { parse_mode: string; text: string }[] = []
  const mailKeys: (string | null)[] = []
  let mailUnavailable = false
  t.mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
    if (String(input).includes("api.resend.com")) {
      mailKeys.push(new Headers(init?.headers).get("idempotency-key"))
      if (mailUnavailable) return Response.json({ message: "test" }, { status: 503 })
      return Response.json({ id: "stub" })
    }
    if (String(input) === "https://api.telegram.org/bottest/sendMessage") {
      const message = JSON.parse(String(init?.body))
      if (message.chat_id === "567") {
        artistMessages.push(message)
        return Response.json({ ok: true })
      }
    }
    attempts++
    return new Response("{}", { status: 503 })
  })
  await applyMigrations()
  const now = new Date()
  await db.exec(`
    INSERT INTO cabinet_users(id, email, password_hash, created_at, telegram_chat_id, telegram_notify_releases)
      VALUES ('a','a@example.invalid','-',NOW(),'123',TRUE), ('b','b@example.invalid','-',NOW(),'345',FALSE);
    INSERT INTO upload_drafts(id,user_id,kind,status,payload_json,created_at,updated_at,expires_at) VALUES
      ('first','A@example.invalid','single','awaiting_payment','{"trackName":"Демо"}',NOW(),NOW(),NOW()+INTERVAL '3 hours'),
      ('second','b','album','collecting','{}',NOW(),NOW(),NOW()+INTERVAL '7 hours'),
      ('future','a','album','collecting','{}',NOW(),NOW(),NOW()+INTERVAL '3 days'),
      ('done','a','album','finalized','{}',NOW(),NOW(),NOW()+INTERVAL '6 hours'),
      ('paid','a','album','paid','{}',NOW(),NOW(),NOW()-INTERVAL '1 hour');
  `)
  assert.equal((await remindExpiringUploadDrafts(now)).length, 2)
  assert.equal((await remindExpiringUploadDrafts(now)).length, 0)
  assert.equal((await expireOverdueUploadDrafts(now.toISOString())).length, 0)
  const notices = await query("SELECT * FROM cabinet_notifications ORDER BY user_id")
  assert.equal(notices.length, 2)
  assert.match(notices[0].body, /Демо.+по Москве/)
  assert.equal(notices[0].user_id, "a")
  assert.equal((await query("SELECT id FROM notification_outbox")).length, 1)
  const first = await drainNotifications()
  assert.equal(first.counts.pending, 1)
  assert.equal(attempts, 1)
  await drainNotifications()
  assert.equal(attempts, 1)
  // Срок изменился, и оба напоминания ещё попадают в ближайшие 24 часа.
  await execute("UPDATE upload_drafts SET expires_at=expires_at + INTERVAL '1 hour' WHERE id='first'")
  const [next] = await remindExpiringUploadDrafts(now)
  assert.equal(await countUnreadCabinetNotifications("a"), 1)
  assert.deepEqual((await listCabinetNotifications("a")).map(n => n.id), [next])
  await execute("UPDATE notification_outbox SET available_at=NOW() WHERE attempts>0")
  const stale = await drainNotifications({ ids: ["bell:" + notices[0].id] })
  assert.equal(stale.counts.skipped, 1)
  assert.ok(next)
  assert.equal(attempts, 1)
  await execute("UPDATE cabinet_users SET telegram_notify_releases=FALSE WHERE id='a'")
  await execute("UPDATE notification_outbox SET available_at=NOW()")
  assert.equal((await drainNotifications()).counts.skipped, 1)
  assert.equal(attempts, 1)
  await execute("UPDATE upload_drafts SET expires_at=expires_at + INTERVAL '2 hours' WHERE id='first'")
  assert.equal((await remindExpiringUploadDrafts(now)).length, 1)
  await db.exec(`
    INSERT INTO cabinet_notifications (id,user_id,type,title,created_at) VALUES
      ('ai','a','release_ai_analysis','AI',NOW()), ('help','a','support_reply','Поддержка',NOW());
    INSERT INTO cabinet_announcements (id,title,body,active,created_at) VALUES ('news','Новость','Текст',TRUE,NOW());
    UPDATE cabinet_announcements SET active=FALSE;
    UPDATE cabinet_users SET telegram_chat_id=NULL WHERE id='a';
  `)
  assert.equal((await drainNotifications()).counts.skipped, 3)
  assert.equal(attempts, 1)

  const [telegram, email] = await enqueueNotifications([
    { channel: "staff_telegram", message: "test" },
    { channel: "email", to: ["staff@example.invalid"], subject: "test", html: "test" },
  ])
  const oneChannel = await drainNotifications({ send: async job => {
    if (job.channel === "email") throw new Error("offline")
    return { status: "sent" }
  } })
  assert.equal(oneChannel.completed.has(telegram), true)
  assert.equal(oneChannel.counts.pending, 1)
  assert.equal((await queryOne("SELECT payload FROM notification_outbox WHERE id=?", [telegram]))?.payload, null)
  await execute("UPDATE notification_outbox SET available_at=NOW(), lease='interrupted' WHERE id=?", [email])
  const retry = await drainNotifications({ send: async () => ({ status: "sent" }) })
  assert.deepEqual([...retry.completed], [email])
  const after = await queryOne("SELECT attempts,payload FROM notification_outbox WHERE id=?", [email])
  assert.equal(after?.attempts, 2)
  assert.equal(after?.payload, null)
  await enqueueNotifications([{ channel: "staff_telegram", message: "expired" }])
  await execute("UPDATE notification_outbox SET expires_at=NOW() WHERE status='pending'")
  const cronUrl = "https://example.invalid/api/cron/notifications"
  assert.equal((await cron(new Request(cronUrl, { method: "POST" }))).status, 401)
  const accepted = () => cron(new Request(cronUrl, { method: "POST", headers: { authorization: "Bearer test" } }))
  assert.equal((await accepted()).status, 503)
  assert.equal((await accepted()).status, 200)
  assert.equal((await query("SELECT id FROM notification_outbox WHERE payload IS NOT NULL")).length, 0)

  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-22T23:58:00+03:00") })
  const due = "2026-12-28T17:00:00.000Z"
  await execute("UPDATE cabinet_users SET subscription_name='Start', autopay_plan_id='start', autopay_enabled=TRUE, autopay_next_charge_at=? WHERE id='a'", [due])
  const reminder = {
    reminder: { userId: "a", due }, to: ["a@example.invalid"], subject: "test", html: "test",
  }
  assert.deepEqual(await queueEmail(reminder), { ok: true, queued: false })
  assert.deepEqual(await queueEmail(reminder), { ok: true, duplicate: true })
  assert.deepEqual(mailKeys, ["autopay:a:" + due])

  // Повтор после сбоя почты попал на начало дня отключения. Срок вычисляем из due и для старых заданий.
  await execute("UPDATE cabinet_users SET subscription_name='Start', autopay_plan_id='start', autopay_enabled=TRUE, autopay_next_charge_at=? WHERE id='b'", [due])
  const retryReminder = { ...reminder, reminder: { userId: "b", due }, to: ["b@example.invalid"] }
  const id = "autopay:b:" + due
  mailUnavailable = true
  assert.deepEqual(await queueEmail(retryReminder), { ok: true, queued: true })
  mailUnavailable = false
  t.mock.timers.setTime(Date.parse("2026-12-23T00:00:00+03:00"))
  const drained = await drainNotifications({ ids: [id] })
  assert.deepEqual(drained.counts, { skipped: 1, sent: 0, pending: 0, failed: 0 })
  assert.deepEqual(await queryOne("SELECT status, payload FROM notification_outbox WHERE id=?", [id]),
    { status: "skipped", payload: null })
  assert.deepEqual(await queueEmail(retryReminder), { ok: true, skipped: true })
  assert.deepEqual(mailKeys, ["autopay:a:" + due, id])
  t.mock.timers.reset()

  // Последняя копия демо остаётся доступной для разбора. Любой подтверждённый канал снимает сигнал.
  const form = await enqueueNotifications([
    { channel: "staff_telegram", message: "demo" },
    { channel: "email", to: ["staff@example.invalid"], subject: "demo", html: "demo" },
  ], "example")
  await drainNotifications({ ids: form, send: async () => ({ status: "failed" }) })
  const failed = await accepted()
  assert.equal(failed.status, 503)
  assert.equal((await failed.json()).undeliveredForms, 1)
  assert.equal((await queryOne("SELECT payload FROM notification_outbox WHERE id=?", [form[0]]))?.payload.message, "demo")
  await execute("UPDATE notification_outbox SET status='sent',payload=NULL WHERE id=?", [form[0]])
  assert.equal((await accepted()).status, 200)
  await execute("UPDATE notification_outbox SET finished_at=NOW()-INTERVAL '8 days' WHERE id LIKE 'form:%'")
  await accepted()
  assert.equal((await query("SELECT id FROM notification_outbox WHERE id LIKE 'form:%'")).length, 0)

  await t.test("ссылки на кабинеты артистов приходят только при переходе в released", async () => {
    const base = "https://stage.example.invalid"
    process.env.NEXT_PUBLIC_SITE_URL = base + "/"
    await execute(`INSERT INTO cabinet_users(id, email, password_hash, created_at, telegram_chat_id, telegram_notify_releases)
      VALUES ('c', 'c@example.invalid', '-', NOW(), '567', TRUE)`)
    const release = {
      releaseUserKey: "c@example.invalid", releaseId: "demo", releaseTitle: "<Демо> & тест", noteChanged: false,
    }
    const path = "/cabinet/distribution/music/demo"
    const releasedPath = path + "#artist-accounts"
    await tryNotifyReleaseModeration({ ...release, prevStatus: "sent_to_platforms", nextStatus: "approved_by_platforms" })
    await tryNotifyReleaseModeration({ ...release, prevStatus: "approved_by_platforms", nextStatus: "released" })
    await tryNotifyReleaseModeration({ ...release, prevStatus: "released", nextStatus: "released" })
    const notices = await listCabinetNotifications("c")
    assert.deepEqual(notices.map(n => n.href).sort(), [path, releasedPath])

    // wakeNotifications запускает доставку в фоне. Дожидаемся записи результата обеих отправок.
    const deadline = Date.now() + 3000
    while (Date.now() < deadline) {
      const jobs = await query("SELECT status FROM notification_outbox WHERE user_id='c'")
      if (jobs.length === 2 && jobs.every(job => job.status === "sent")) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.deepEqual((await query("SELECT status FROM notification_outbox WHERE user_id='c'")).map(job => job.status), ["sent", "sent"])
    assert.equal(artistMessages.length, 2)
    const links = (html: string) => Array.from(html.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g), m => [m[1], m[2]])
    const before = artistMessages.find(m => m.text.includes(base + path + '"'))
    assert.ok(before)
    assert.deepEqual(links(before.text), [[base + path, "Открыть в кабинете"]])
    const released = artistMessages.find(m => m.text.includes(base + releasedPath))
    assert.ok(released)
    assert.equal(released.parse_mode, "HTML")
    assert.match(released.text, /&lt;Демо&gt; &amp; тест/)
    assert.match(released.text, /Как получить доступ к кабинету артиста/)
    const guide = base + "/blog/" + ARTIST_ACCESS_SLUG + "#"
    assert.deepEqual(links(released.text), [
      [base + releasedPath, "Открыть в кабинете"],
      [guide + "yandex-music", "Яндекс Музыка"],
      [guide + "vk-music", "VK Музыка"],
      [guide + "zvuk", "Звук"],
      [guide + "apple-music", "Apple Music"],
      [guide + "spotify", "Spotify"],
    ])
  })
})
