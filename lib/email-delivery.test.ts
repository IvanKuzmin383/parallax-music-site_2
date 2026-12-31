import assert from "node:assert/strict"
import test from "node:test"

test("Resend отправляет готовый HTML с ключом повтора и не скрывает отказ провайдера", async t => {
  const originalKey = process.env.RESEND_API_KEY
  process.env.RESEND_API_KEY = "local-test"
  t.after(() => {
    if (originalKey === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = originalKey
  })

  const calls: Request[] = []
  t.mock.method(globalThis, "fetch", async (input: string | Request, init?: RequestInit) => {
    calls.push(new Request(input, init))
    return calls.length === 1
      ? Response.json({ id: "local-message" })
      : Response.json({ name: "validation_error", message: "Invalid request" }, { status: 422 })
  })
  const { sendStaffNotificationEmail } = await import("./email")
  const email = {
    to: ["staff@example.invalid"],
    html: "<p>Проверка</p>",
    subject: "Проверка",
    idempotencyKey: "test-repeat",
  }
  assert.deepEqual(await sendStaffNotificationEmail(email), { ok: true })
  assert.equal(calls[0].method, "POST")
  assert.equal(calls[0].headers.get("idempotency-key"), email.idempotencyKey)
  const body = await calls[0].json()
  assert.deepEqual(body.to, email.to)
  assert.equal(body.html, email.html)
  assert.equal(body.subject, email.subject)
  assert.deepEqual(await sendStaffNotificationEmail(email), { ok: false, error: "email_provider" })
  assert.equal(calls.length, 2)
})
