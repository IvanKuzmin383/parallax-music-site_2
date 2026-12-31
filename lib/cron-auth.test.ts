import { strict as assert } from "node:assert"
import { test } from "node:test"
import { verifyCronSecret } from "./cron-auth"

test("cron requires a configured secret and only cleanup accepts legacy scheduled requests", () => {
  const original = process.env.CRON_SECRET
  const url = "https://test.invalid/cron"
  try {
    delete process.env.CRON_SECRET
    assert.equal(verifyCronSecret(new Request(url), true), false)
    process.env.CRON_SECRET = "test-only"
    const legacy = new Request(url + "?secret=test-only")
    assert.equal(verifyCronSecret(legacy), false)
    assert.equal(verifyCronSecret(legacy, true), true)
    assert.equal(verifyCronSecret(new Request(url), true), false)
    const bearer = new Request(url, { headers: { authorization: "Bearer test-only" } })
    assert.equal(verifyCronSecret(bearer), true)
    assert.equal(verifyCronSecret(bearer, true), true)
    const wrong = new Request(legacy.url, { headers: { authorization: "Bearer other" } })
    assert.equal(verifyCronSecret(wrong, true), false)
  } finally {
    if (original === undefined) delete process.env.CRON_SECRET
    else process.env.CRON_SECRET = original
  }
})
