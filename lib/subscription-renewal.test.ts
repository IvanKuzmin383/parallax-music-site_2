import test from "node:test"
import assert from "node:assert/strict"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { applyMigrations } from "./db"
import { closePool, getPool, execute, query, queryOne } from "./database"
import { claimRecurringSubscriptionOrder, createOrder, getOrderById } from "./orders"
import { claimRenewalCharge } from "./tbank-subscription"
import { subscriptionBillingAction } from "./subscription-notification-config"
import { formatAutopayChargeTime, formatMoscowDateString } from "./moscow-time"
import { artistSubscriptionEnd } from "./cabinet-artist-subscriptions"
import { isCabinetSubscriptionExpiredForNavigation } from "./cabinet-subscription-gate"
import { getSubscriptionPlanPurchaseBlockReason } from "./subscription-plan-eligibility"
import { getLatestMoscowDisableDateYmdBeforeCharge, isRussianBusinessDayMoscow } from "./business-days-ru"
import {
  applyPendingSubscriptionAutopayOnRegister,
  fulfillSubscriptionOrder,
} from "./fulfill-subscription-order"
import { listCabinetUsersWithActiveAutopay, touchAutopayReminderSent } from "./cabinet-users"
import {
  getPendingSubscriptionAutopay,
  upsertPendingSubscriptionAutopay,
} from "./pending-subscription-autopay"

test("последний день включён по Москве, конец месяца округляется один раз за весь период", () => {
  const end = "2027-01-30T21:15:00.000Z" // 31 января, 00:15 МСК
  const paid = new Date("2027-01-31T20:59:59.999Z")
  assert.equal(artistSubscriptionEnd(paid, 1, end), "2027-02-27T21:15:00.000Z")
  assert.equal(artistSubscriptionEnd(paid, 2, end), "2027-03-30T21:15:00.000Z")
  assert.equal(artistSubscriptionEnd(new Date("2027-01-31T21:00:00Z"), 1, end), "2027-02-28T21:00:00.000Z")
  assert.equal(artistSubscriptionEnd(new Date("2028-02-29T11:00:00Z"), 12), "2029-02-28T11:00:00.000Z")
})

test("лимит покупки и доступ к загрузке учитывают независимые слоты", () => {
  const tracks = ["A", "B", "B", "B", "B"].map(artistName => ({ artistName, status: "released" }))
  const a = { artistName: " a ", subscriptionName: "Start" }
  const b = { artistName: "B", subscriptionName: "Pro" }
  assert.equal(getSubscriptionPlanPurchaseBlockReason("start", tracks, a), null)
  assert.equal(getSubscriptionPlanPurchaseBlockReason("pro", tracks, b), null)
  assert.ok(getSubscriptionPlanPurchaseBlockReason("start", tracks, b))
  assert.ok(getSubscriptionPlanPurchaseBlockReason("pro", tracks))
  const expired = { subscriptionName: "Start", subscriptionExpiresAt: "2001-01-01" }
  const active = { subscriptionExpiresAt: "2999-01-01" }
  assert.equal(isCabinetSubscriptionExpiredForNavigation({ ...expired, artistSubscriptions: [expired, active] }), false)
  assert.equal(isCabinetSubscriptionExpiredForNavigation({ ...expired, artistSubscriptions: [expired] }), true)
})

test("автопродление в 20:00 МСК не запускается раньше указанного времени", () => {
  const due = new Date("2026-12-28T17:00:00Z")
  const sent = new Date("2026-12-22T10:00:00+03:00")
  assert.match(formatAutopayChargeTime(due), /28\.12\.2026.*20:00:00 МСК/)
  const action = (time: string) => subscriptionBillingAction(due, sent, new Date("2026-12-28T" + time + "+03:00"))
  assert.equal(action("03:00:00"), "wait")
  assert.equal(action("19:59:59.999"), "wait")
  assert.equal(action("20:00:00"), "charge")
  assert.equal(action("23:45:00"), "charge")
  assert.equal(subscriptionBillingAction(due, null, due), "charge")
  assert.equal(subscriptionBillingAction(new Date(NaN), null, due), "wait")
})

test("напоминание учитывает выходные, пропуск даты отправки и смену московских суток", () => {
  const due = new Date("2026-12-28T20:00:00+03:00")
  assert.equal(getLatestMoscowDisableDateYmdBeforeCharge(due), "2026-12-23")
  const first = new Date("2026-12-20T21:00:00Z")
  const nextRun = new Date("2026-12-22T10:00:00+03:00")
  const cutoff = new Date("2026-12-22T21:00:00Z")
  assert.equal(subscriptionBillingAction(due, null, new Date(first.getTime() - 1)), "wait")
  assert.equal(subscriptionBillingAction(due, null, first), "remind")
  assert.equal(subscriptionBillingAction(due, null, nextRun), "remind")
  assert.equal(subscriptionBillingAction(due, first, nextRun), "wait")
  assert.equal(subscriptionBillingAction(due, null, new Date(cutoff.getTime() - 1)), "remind")
  assert.equal(subscriptionBillingAction(due, null, cutoff), "wait")
  assert.equal(subscriptionBillingAction(due, null, new Date("2026-12-26T10:00:00+03:00")), "wait")
  assert.equal(subscriptionBillingAction(due, null, new Date(due.getTime() - 1)), "wait")
})

test("даты отключения и писем учитывают новогодние каникулы и рабочую субботу", () => {
  for (const year of [2026, 2027]) {
    let working = 0
    for (let day = Date.UTC(year, 0, 1); day < Date.UTC(year + 1, 0, 1); day += 86_400_000) {
      if (isRussianBusinessDayMoscow(new Date(day))) working++
    }
    assert.equal(working, 247, String(year))
  }
  const january = new Date("2027-01-11T08:00:00+03:00")
  assert.equal(getLatestMoscowDisableDateYmdBeforeCharge(january), "2026-12-28")
  assert.equal(subscriptionBillingAction(january, null, new Date("2026-12-26T00:00:00+03:00")), "remind")
  assert.equal(subscriptionBillingAction(january, null, new Date("2026-12-28T00:00:00+03:00")), "wait")
  assert.equal(isRussianBusinessDayMoscow(new Date("2027-02-20T10:00:00Z")), true)
  assert.equal(isRussianBusinessDayMoscow(new Date("2027-02-22T10:00:00Z")), false)
  assert.equal(getLatestMoscowDisableDateYmdBeforeCharge(new Date("2027-02-26T12:00:00Z")), "2027-02-20")
})

test("автопродление и смена тарифа на изолированной БД", async (t) => {
  const saved = process.env
  process.env = {
    NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    NEXT_PUBLIC_SITE_URL: "https://music.example.invalid",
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
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Сеть в тесте отключена")
  })
  await applyMigrations()

  async function setup(id: string) {
    const email = id + "@example.invalid"
    const dueAt = new Date(Date.now() - 3_600_000).toISOString()
    await execute(
      `INSERT INTO cabinet_users(id,email,password_hash,created_at,artist_name,subscription_name,
        subscription_expires_at,autopay_enabled,autopay_plan_id,autopay_period,autopay_periods_count,
        autopay_next_charge_at,tbank_rebill_id)
       VALUES (?,?,'-',NOW(),'Artist','Start',?,TRUE,'start','month',1,?,'old')`,
      [id, email, dueAt, dueAt]
    )
    await execute(
      `INSERT INTO cabinet_user_artist_subscriptions
       (id,user_id,artist_name,subscription_name,subscription_expires_at,created_at,updated_at)
       VALUES (?,?,'Artist','Start',?,NOW(),NOW())`,
      [id, id, dueAt]
    )
    const reserve = (expectedDueAt = dueAt) =>
      claimRecurringSubscriptionOrder({
        userId: id,
        userEmail: email,
        planId: "start",
        period: "month",
        periodsCount: 1,
        totalAmount: "390.00",
        dueAt: expectedDueAt,
        rebillId: "old",
      })
    async function confirm(orderId: string, rebill?: string, paidAt = new Date().toISOString()) {
      const order = await getOrderById(orderId)
      assert.ok(order?.orderType === "subscription")
      await fulfillSubscriptionOrder({
        order,
        paymentId: "bank-" + orderId,
        paidAt,
        tbankRebillId: rebill,
      })
    }
    const buy = async (planId: "start" | "pro", autopay = false, extra = false) => {
      const order = await createOrder({
        orderType: "subscription",
        userId: id,
        userEmail: email,
        planId,
        period: "year",
        periodsCount: 1,
        totalAmount: planId === "pro" ? "7080.00" : "3480.00",
        autopayRequested: autopay,
        serviceDetails: extra ? { subscriptionPurchaseIntent: "extra_slot" } : undefined,
      })
      // RebillId без явного согласия не включает новый график.
      await confirm(order.id, "new")
      return order.id
    }
    const state = async () => {
      const user = await queryOne(
        `SELECT subscription_name,subscription_expires_at,autopay_enabled,
        autopay_plan_id,autopay_period,autopay_next_charge_at,tbank_rebill_id FROM cabinet_users WHERE id=?`,
        [id]
      )
      assert.ok(user)
      const slots = await query(
        "SELECT * FROM cabinet_user_artist_subscriptions WHERE user_id=? ORDER BY created_at",
        [id]
      )
      return { user, slots }
    }
    const renewSlot = async (slotId: string, planId: "start" | "pro" = "start") => {
      const order = await createOrder({
        orderType: "subscription", userId: id, userEmail: email, planId, period: "month", periodsCount: 1,
        totalAmount: planId === "pro" ? "849.00" : "390.00", serviceDetails: { slotId },
      })
      assert.ok(order.orderType === "subscription")
      assert.equal(order.serviceDetails?.slotId, slotId)
      return order.id
    }
    return { email, dueAt, reserve, confirm, buy, state, renewSlot }
  }

  await t.test("А продлевается от своего срока, Б после перерыва от оплаты. Повторы не сдвигают даты", async () => {
    const f = await setup("duet")
    const aEnd = "2027-01-31T10:00:00.000Z"
    const bEnd = "2027-02-10T12:00:00.000Z"
    // У старого профиля в общей дате записан более поздний срок Б.
    await execute("UPDATE cabinet_users SET subscription_expires_at=?, autopay_next_charge_at=?, artist_name='B' WHERE id='duet'", [bEnd, aEnd])
    await execute("UPDATE cabinet_user_artist_subscriptions SET subscription_expires_at=?, artist_name='A' WHERE id='duet'", [aEnd])
    await execute(`INSERT INTO cabinet_user_artist_subscriptions
      (id,user_id,artist_name,subscription_name,subscription_expires_at,created_at,updated_at)
      VALUES ('duet-b','duet','B','Pro',?,NOW(),NOW())`, [bEnd])
    const first = await f.state()
    const b = await f.renewSlot("duet-b", "pro")
    const a = await f.renewSlot("duet")
    await f.confirm(a, undefined, "2027-01-17T10:00:00Z")
    const afterA = await f.state()
    assert.equal(afterA.slots[0].artist_name, "A")
    assert.equal(new Date(afterA.slots[0].subscription_expires_at).toISOString(), "2027-02-28T10:00:00.000Z")
    assert.deepEqual(afterA.user.autopay_next_charge_at, afterA.slots[0].subscription_expires_at)
    assert.deepEqual(afterA.user.subscription_expires_at, afterA.slots[0].subscription_expires_at)
    assert.deepEqual(afterA.slots[1], first.slots[1])
    await f.confirm(a)
    assert.deepEqual(await f.state(), afterA)
    await f.confirm(b, "unrequested", "2027-02-14T08:30:00Z")
    const afterB = await f.state()
    assert.equal(afterB.slots[1].artist_name, "B")
    assert.equal(new Date(afterB.slots[1].subscription_expires_at).toISOString(), "2027-03-14T08:30:00.000Z")
    assert.deepEqual(afterB.user, afterA.user)
    assert.deepEqual(afterB.slots[0], afterA.slots[0])
    await f.confirm(b)
    assert.deepEqual(await f.state(), afterB)
  })

  await t.test("дополнительный слот того же тарифа не меняет срок и карту основного", async () => {
    const f = await setup("same-plan")
    const before = await f.state()
    const extra = await f.buy("start", true, true)
    const newSlot = await f.state()
    assert.deepEqual(newSlot.user, before.user)
    assert.deepEqual(newSlot.slots[0], before.slots[0])
    assert.equal(newSlot.slots[1].artist_name, null)
    await f.confirm(extra)
    assert.deepEqual(await f.state(), newSlot)
    const orderId = await f.renewSlot(newSlot.slots[1].id)
    await f.confirm(orderId, "another")
    const manual = await f.state()
    assert.deepEqual(manual.user, before.user)
    assert.deepEqual(manual.slots[0], before.slots[0])
    assert.equal(manual.slots[1].artist_name, null)
    assert.ok(new Date(manual.slots[1].subscription_expires_at) > new Date(newSlot.slots[1].subscription_expires_at))
    const auto = await f.reserve()
    assert.ok(auto)
    const reserved = await getOrderById(auto)
    assert.ok(reserved?.orderType === "subscription")
    assert.equal(reserved.serviceDetails?.slotId, "same-plan")
    await f.confirm(auto)
    const after = await f.state()
    assert.deepEqual(after.slots[1], manual.slots[1])
    assert.deepEqual(after.user.autopay_next_charge_at, after.slots[0].subscription_expires_at)
    assert.equal(after.user.tbank_rebill_id, "old")
    assert.equal((await getOrderById(auto))?.status, "paid")
  })

  await t.test("чужой, удалённый или неоднозначный слот не заменяется другим при оплате", async () => {
    const f = await setup("no-swap")
    const other = await setup("other-slot")
    const otherBefore = await other.state()
    const foreign = await f.renewSlot("other-slot")
    const before = await f.state()
    await f.confirm(foreign)
    assert.equal((await getOrderById(foreign))?.status, "pending")
    assert.deepEqual(await other.state(), otherBefore)
    assert.deepEqual(await f.state(), before)
    await execute(`INSERT INTO cabinet_user_artist_subscriptions
      (id,user_id,artist_name,subscription_name,subscription_expires_at,created_at,updated_at)
      VALUES ('ambiguous','no-swap','B','Start',?,NOW(),NOW())`, [f.dueAt])
    assert.equal(await f.reserve(), null)
    const removed = await f.renewSlot("ambiguous")
    await execute("DELETE FROM cabinet_user_artist_subscriptions WHERE id='ambiguous'")
    await f.confirm(removed)
    await f.confirm(removed)
    assert.equal((await getOrderById(removed))?.status, "pending")
    assert.deepEqual(await f.state(), before)
    const recurring = await f.reserve()
    assert.ok(recurring)
    await execute("UPDATE cabinet_user_artist_subscriptions SET id='replacement' WHERE id='no-swap'")
    const replacement = await f.state()
    assert.equal(await claimRenewalCharge(recurring, "bank-replacement", "390.00", "old", f.dueAt), false)
    assert.equal((await getOrderById(recurring))?.paymentId, undefined)
    await f.confirm(recurring)
    assert.equal((await getOrderById(recurring))?.status, "pending")
    assert.deepEqual(await f.state(), replacement)
  })

  await t.test("между резервом и Charge повторно проверяются владелец, тариф и точный срок слота", async () => {
    const f = await setup("slot-change")
    const orderId = await f.reserve()
    assert.ok(orderId)
    const claim = () => claimRenewalCharge(orderId, "bank-slot", "390.00", "old", f.dueAt)
    await execute("UPDATE cabinet_user_artist_subscriptions SET user_id='other-slot' WHERE id='slot-change'")
    assert.equal(await claim(), false)
    await execute("UPDATE cabinet_user_artist_subscriptions SET user_id='slot-change', subscription_name='Pro' WHERE id='slot-change'")
    assert.equal(await claim(), false)
    await execute(`UPDATE cabinet_user_artist_subscriptions SET subscription_name='Start',
      subscription_expires_at=subscription_expires_at+INTERVAL '1 second' WHERE id='slot-change'`)
    assert.equal(await claim(), false)
    assert.equal((await getOrderById(orderId))?.paymentId, undefined)
    await execute("UPDATE cabinet_user_artist_subscriptions SET subscription_expires_at=? WHERE id='slot-change'", [f.dueAt])
    assert.equal(await claim(), true)
  })

  await t.test("БД не резервирует будущий платёж и не даёт выполнить Charge до срока", async () => {
    const f = await setup("future")
    const future = new Date(Date.now() + 60_000)
    const dueAt = future.toISOString()
    await execute("UPDATE cabinet_users SET autopay_next_charge_at=? WHERE id='future'", [dueAt])
    assert.equal(await f.reserve(dueAt), null)
    assert.equal(await f.reserve(), null)
    // Уже существующий заказ на ту же дату тоже не разрешает списать раньше срока.
    await execute(`INSERT INTO orders (id,order_type,status,user_id,plan_id,period,periods_count,total_amount,
        is_recurring_renewal,renewal_due_day,created_at)
      VALUES ('early','subscription','pending','future','start','month',1,'390.00',TRUE,?::date,NOW())`,
      [formatMoscowDateString(future)])
    assert.equal(await claimRenewalCharge("early", "bank-early", "390.00", "old", dueAt), false)
    assert.equal((await queryOne("SELECT payment_id FROM orders WHERE id='early'"))?.payment_id, null)
  })

  await t.test("перенос внутри суток между резервом и Init отменяет попытку по старому времени", async () => {
    const f = await setup("rescheduled")
    const other = new Date(f.dueAt)
    other.setUTCMilliseconds((other.getUTCMilliseconds() + 500) % 1000)
    assert.equal(await f.reserve(other.toISOString()), null)
    const id = await f.reserve()
    assert.ok(id)
    await execute("UPDATE cabinet_users SET autopay_next_charge_at=? WHERE id='rescheduled'", [other.toISOString()])
    await touchAutopayReminderSent("rescheduled", f.dueAt)
    const user = await queryOne("SELECT autopay_last_reminder_sent_at FROM cabinet_users WHERE id='rescheduled'")
    assert.equal(user?.autopay_last_reminder_sent_at, null)
    assert.equal(await claimRenewalCharge(id, "bank-old", "390.00", "old", f.dueAt), false)
    assert.equal((await queryOne("SELECT payment_id FROM orders WHERE id=?", [id]))?.payment_id, null)
  })

  await t.test("после покупки Pro старый Start больше не резервируется", async () => {
    const f = await setup("changed")
    const orderId = await f.buy("pro")
    const { user, slots } = await f.state()
    assert.equal(user.subscription_name, "Pro")
    assert.equal(user.autopay_enabled, false)
    assert.equal(user.autopay_next_charge_at, null)
    assert.equal(user.tbank_rebill_id, null)
    assert.ok(new Date(user.subscription_expires_at).getTime() > Date.now() + 360 * 86400000)
    assert.equal(slots.length, 1)
    assert.equal(slots[0].subscription_name, "Pro")
    assert.deepEqual(slots[0].subscription_expires_at, user.subscription_expires_at)
    assert.equal(await f.reserve(), null)
    await f.confirm(orderId)
    assert.deepEqual(await f.state(), { user, slots })
  })

  await t.test("старый график в БД исключён до резерва и после Init", async () => {
    const f = await setup("stale")
    const orderId = await f.reserve()
    assert.ok(orderId)
    await execute("UPDATE cabinet_users SET subscription_name='Pro' WHERE id='stale'")
    assert.ok(!(await listCabinetUsersWithActiveAutopay()).some((u) => u.id === "stale"))
    assert.equal(await claimRenewalCharge(orderId, "bank-" + orderId, "390.00", "old", f.dueAt), false)
    await execute("DELETE FROM orders WHERE id=?", [orderId])
    assert.equal(await f.reserve(), null)
  })

  await t.test("позднее подтверждение старого платежа требует сверки и не меняет новый срок", async () => {
    const f = await setup("late")
    const old = await f.reserve()
    assert.ok(old)
    assert.equal(await claimRenewalCharge(old, "bank-" + old, "390.00", "old", f.dueAt), true)
    await f.buy("pro", true)
    const before = await f.state()
    assert.equal(before.user.autopay_plan_id, "pro")
    assert.equal(before.user.tbank_rebill_id, "new")
    assert.deepEqual(before.user.autopay_next_charge_at, before.user.subscription_expires_at)
    await f.confirm(old, "old")
    await f.confirm(old, "old")
    assert.deepEqual(await f.state(), before)
    const order = await queryOne("SELECT * FROM orders WHERE id=?", [old])
    assert.equal(order?.status, "pending")
    assert.equal(order?.payment_id, "bank-" + old)
    assert.ok(order?.subscription_fulfillment_started_at)
  })

  await t.test("обычное продление один раз сдвигает срок и сохраняет карту", async () => {
    const f = await setup("normal")
    const old = await f.reserve()
    assert.ok(old)
    assert.equal(await claimRenewalCharge(old, "bank-" + old, "390.00", "old", f.dueAt), true)
    assert.equal(await claimRenewalCharge(old, "again", "390.00", "old", f.dueAt), false)
    await f.confirm(old)
    const before = await f.state()
    assert.equal((await getOrderById(old))?.status, "paid")
    assert.equal(before.user.tbank_rebill_id, "old")
    assert.deepEqual(before.user.autopay_next_charge_at, before.user.subscription_expires_at)
    assert.ok(new Date(before.user.subscription_expires_at).getTime() > Date.now())
    await f.confirm(old)
    assert.deepEqual(await f.state(), before)
    await f.buy("pro")
    assert.equal((await f.state()).user.subscription_name, "Pro")
  })

  await t.test("продление того же тарифа вручную и дополнительный слот", async () => {
    const f = await setup("manual")
    await f.buy("start")
    const { user } = await f.state()
    assert.equal(user.autopay_period, "month")
    assert.equal(user.tbank_rebill_id, "old")
    assert.deepEqual(user.autopay_next_charge_at, user.subscription_expires_at)
    assert.equal(await f.reserve(), null)
    await f.buy("pro", false, true)
    const after = await f.state()
    assert.equal(after.slots.length, 2)
    assert.equal(after.user.subscription_name, "Start")
    assert.equal(after.user.autopay_plan_id, "start")
    assert.deepEqual(after.user.autopay_next_charge_at, user.autopay_next_charge_at)
  })

  await t.test("при регистрации нельзя включить привязку другого тарифа", async () => {
    const f = await setup("guest")
    await execute("UPDATE cabinet_users SET autopay_enabled=FALSE, tbank_rebill_id=NULL WHERE id='guest'")
    await upsertPendingSubscriptionAutopay({
      email: f.email,
      planId: "pro",
      period: "year",
      periodsCount: 1,
      tbankRebillId: "stale",
    })
    await applyPendingSubscriptionAutopayOnRegister("guest", f.email)
    assert.equal((await f.state()).user.autopay_enabled, false)
    assert.equal(await getPendingSubscriptionAutopay(f.email), null)
  })

  await t.test("смена тарифа до регистрации исключает восстановление старой карты при возврате на Start", async () => {
    const email = "guest-switch@example.invalid"
    const pay = async (planId: "start" | "pro", card?: string) => {
      const order = await createOrder({
        orderType: "subscription", userEmail: email, planId, period: "month", periodsCount: 1,
        totalAmount: planId === "pro" ? "849.00" : "390.00", autopayRequested: Boolean(card),
      })
      assert.ok(order.orderType === "subscription")
      await fulfillSubscriptionOrder({
        order, paymentId: "bank-" + order.id, paidAt: new Date().toISOString(), tbankRebillId: card,
      })
      assert.equal((await getOrderById(order.id))?.status, "paid")
    }
    await pay("start", "first-card")
    await pay("start")
    assert.equal((await getPendingSubscriptionAutopay(email))?.tbankRebillId, "first-card")
    await pay("pro")
    assert.equal(await getPendingSubscriptionAutopay(email), null)
    await pay("start")
    const f = await setup("guest-switch")
    await execute("UPDATE cabinet_users SET autopay_enabled=FALSE, tbank_rebill_id=NULL WHERE id='guest-switch'")
    await applyPendingSubscriptionAutopayOnRegister("guest-switch", email)
    const { user } = await f.state()
    assert.equal(user.autopay_enabled, false)
    assert.equal(user.tbank_rebill_id, null)
  })

  await t.test("старый платёж без расчётной даты не сдвигает новый график", async () => {
    const f = await setup("legacy")
    const old = await f.reserve()
    assert.ok(old)
    await execute("UPDATE orders SET renewal_due_day=NULL WHERE id=?", [old])
    await f.buy("start", true)
    const before = await f.state()
    await f.confirm(old, "old")
    assert.deepEqual(await f.state(), before)
    assert.equal((await getOrderById(old))?.status, "pending")
  })

  async function pendingStart(id: string, autopayRequested: boolean) {
    const f = await setup(id)
    const old = await createOrder({
      orderType: "subscription",
      userId: id,
      userEmail: f.email,
      planId: "start",
      totalAmount: "390.00",
      period: "month",
      periodsCount: 1,
      autopayRequested,
    })
    await execute("UPDATE orders SET created_at=NOW()-INTERVAL '1 hour' WHERE id=?", [old.id])
    return { ...f, oldId: old.id }
  }

  for (const autopay of [true, false]) {
    const kind = autopay ? "первая привязка" : "разовая оплата"
    await t.test(`поздняя ${kind} Start не заменяет последующую покупку Pro`, async () => {
      const f = await pendingStart(autopay ? "binding" : "one-time", autopay)
      await f.buy("pro", true)
      const before = await f.state()
      assert.equal(before.user.subscription_name, "Pro")
      assert.equal(before.user.tbank_rebill_id, "new")
      await f.confirm(f.oldId, autopay ? "old" : undefined)
      await f.confirm(f.oldId, autopay ? "old" : undefined)
      assert.deepEqual(await f.state(), before)
      const order = await queryOne("SELECT * FROM orders WHERE id=?", [f.oldId])
      assert.equal(order?.status, "pending")
      assert.equal(order?.payment_id, "bank-" + f.oldId)
      assert.ok(order?.subscription_fulfillment_started_at)
    })
  }

  await t.test("поздняя разовая оплата того же тарифа продлевает срок и сохраняет новую карту", async () => {
    const f = await pendingStart("one-time-same", false)
    await f.buy("start", true)
    const before = await f.state()
    await f.confirm(f.oldId)
    const after = await f.state()
    assert.equal((await getOrderById(f.oldId))?.status, "paid")
    assert.ok(new Date(after.user.subscription_expires_at) > new Date(before.user.subscription_expires_at))
    assert.deepEqual(after.user.autopay_next_charge_at, after.user.subscription_expires_at)
    assert.equal(after.user.autopay_period, "year")
    assert.equal(after.user.tbank_rebill_id, "new")
  })

  await t.test("сбой записи слота откатывает смену тарифа, графика и начало выдачи", async () => {
    const f = await setup("rollback")
    const before = await f.state()
    await execute(`ALTER TABLE cabinet_user_artist_subscriptions ADD CONSTRAINT test_slot_failure
      CHECK (id <> 'rollback' OR subscription_name <> 'Pro')`)
    await assert.rejects(f.buy("pro"), /test_slot_failure/)
    assert.deepEqual(await f.state(), before)
    const pending = await queryOne("SELECT * FROM orders WHERE user_id='rollback'")
    assert.equal(pending?.subscription_fulfillment_started_at, null)
    await execute("ALTER TABLE cabinet_user_artist_subscriptions DROP CONSTRAINT test_slot_failure")
    await f.confirm(pending!.id)
    assert.equal((await f.state()).user.subscription_name, "Pro")
  })
})
