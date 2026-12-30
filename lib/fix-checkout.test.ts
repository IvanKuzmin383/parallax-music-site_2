import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import https from "node:https"
import test from "node:test"
import { NextRequest } from "next/server"
import { POST as cabinetFix } from "../app/api/cabinet/payments/fix-pack/create/route"
import { POST as legacyFix } from "../app/api/cabinet/payments/tracks/create/route"
import { CABINET_SESSION_COOKIE, createCabinetSession, destroyCabinetSession } from "./cabinet-auth"
import { closePool, getPool } from "./database"

test("Fix отклоняет неверное количество, ключ или сумму до создания заказа и обращения к банку", async (t) => {
  const previous = process.env
  process.env = {
    NODE_ENV: "test",
    NEXT_PUBLIC_SITE_URL: "https://example.invalid",
    DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    TBANK_TERMINAL_KEY: "fixture-terminal",
    TBANK_PASSWORD: "fixture-password",
  }
  const email = "fix@example.invalid"
  const session = createCabinetSession(email)
  t.after(async () => {
    destroyCabinetSession(session)
    await closePool()
    process.env = previous
  })
  const blocked = () => { throw new Error("unexpected external call") }
  const fetchCalls = t.mock.method(globalThis, "fetch", blocked)
  const httpsCalls = t.mock.method(https, "request", blocked)
  const connections = t.mock.method(getPool(), "connect", blocked)
  const user = { id: "fixture", email, subscription_name: "Fix", created_at: "2026-04-01" }
  t.mock.method(getPool(), "query", async (sql: string) => {
    assert.match(sql, /^SELECT .* FROM cabinet_users /)
    return { rows: [user] }
  })

  const request = (body: unknown) => new NextRequest("https://example.invalid/", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: `${CABINET_SESSION_COOKIE}=${session}` },
    body: JSON.stringify(body),
  })
  for (const create of [cabinetFix, legacyFix]) {
    user.created_at = create === legacyFix ? "2026-02-01" : "2026-04-01"
    assert.equal((await create(request(null))).status, 400)
    for (const tracksCount of [undefined, null, "", "1", "1.5", 0, -1, 1.5, 51]) {
      const result = await create(request({
        email, tracksCount, consentOfferLicense: true, consentPublicOffer: true,
        consentTermsOfUse: true, consentPersonalData: true, consentPrivacyPolicy: true,
      }))
      assert.equal(result.status, 400)
      assert.match((await result.json()).error, /целое число треков/)
    }
    const expectedAmountRub = create === legacyFix ? 600 : 1000
    for (const fields of [
      { expectedAmountRub },
      { requestId: "bad", expectedAmountRub },
      { requestId: randomUUID() },
      { requestId: randomUUID(), expectedAmountRub: String(expectedAmountRub) },
      { requestId: randomUUID(), expectedAmountRub: -1 },
    ]) {
      const result = await create(request({ tracksCount: 2, consentOfferLicense: true, payMethod: "wallet", ...fields }))
      assert.equal(result.status, 400)
      assert.match((await result.json()).error, /проверьте сумму/)
    }
  }
  assert.equal(fetchCalls.mock.calls.length + httpsCalls.mock.calls.length + connections.mock.calls.length, 0)
})
