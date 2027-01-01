import assert from "node:assert/strict"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import bcrypt from "bcryptjs"
import { NextRequest } from "next/server"
import { POST as setup } from "../app/api/cabinet/2fa/route"
import { POST as login } from "../app/api/cabinet/auth/route"
import { CABINET_SESSION_COOKIE, createCabinetSession } from "./cabinet-auth"
import { closePool, getPool } from "./database"
import { applyMigrations } from "./db"

test("2FA кабинета: локальный QR, подтверждение, вход и отключение", async t => {
  const env = process.env
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => { await closePool(); await db.close(); process.env = env })
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("Внешний запрос") })
  await applyMigrations()
  const email = "qa@example.invalid", password = "synthetic-2fa-only"
  await db.query("INSERT INTO cabinet_users(id,email,password_hash,created_at) VALUES ('qa',$1,$2,NOW())",
    [email, bcrypt.hashSync(password, 4)])
  // RFC 6238, SHA1, 59 секунд, последние шесть цифр.
  t.mock.method(Date, "now", () => 59_000)
  const cookie = CABINET_SESSION_COOKIE + "=" + createCabinetSession(email)
  const req = (body: object) => new NextRequest("https://example.invalid/", {
    method: "POST", headers: { cookie }, body: JSON.stringify(body),
  })
  const response = await setup(req({ action: "setup" }))
  assert.equal(response.status, 200)
  assert.match(response.headers.get("cache-control") ?? "", /no-store/)
  const body = await response.json()
  assert.deepEqual(Object.keys(body).sort(), ["otpauthUrl", "secret"])
  const uri = new URL(body.otpauthUrl)
  assert.equal(uri.protocol, "otpauth:")
  assert.equal(uri.searchParams.get("secret"), body.secret)
  assert.equal((await db.query<{ totp_pending_secret: string }>("SELECT totp_pending_secret FROM cabinet_users WHERE id='qa'")).rows[0].totp_pending_secret, body.secret)
  await db.exec("UPDATE cabinet_users SET totp_pending_secret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'")
  const code = "287082"
  assert.equal((await setup(req({ action: "confirm", code: "000000" }))).status, 400)
  assert.equal((await setup(req({ action: "confirm", code }))).status, 200)
  assert.equal((await login(req({ email, password }))).status, 401)
  assert.equal((await login(req({ email, password, totpCode: code }))).status, 200)
  assert.equal((await setup(req({ action: "disable", password, code }))).status, 200)
  assert.equal((await login(req({ email, password }))).status, 200)
  assert.equal(network.mock.callCount(), 0)
})
