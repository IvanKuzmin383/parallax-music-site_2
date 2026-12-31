import assert from "node:assert/strict"
import { X509Certificate } from "node:crypto"
import https from "node:https"
import test from "node:test"
import tls from "node:tls"
import { tbankAgent } from "./tbank-tls"

test("Т-Банк использует проверяемую цепочку без изменения общих настроек TLS", () => {
  const prior = https.globalAgent.options.ca
  const agent = tbankAgent(new URL("https://securepay.tinkoff.ru/v2/Init"))
  assert.ok(agent)
  assert.notEqual(agent, https.globalAgent)
  assert.equal(https.globalAgent.options.ca, prior)
  assert.equal(agent.options.rejectUnauthorized, true)
  assert.equal(agent.options.checkServerIdentity, undefined)
  assert.equal(agent, tbankAgent(new URL("https://securepay.tinkoff.ru:443/v2/Cancel")))
  const roots = agent.options.ca
  assert.ok(Array.isArray(roots))
  assert.deepEqual(roots.slice(0, -1), tls.getCACertificates?.("default") ?? tls.rootCertificates)
  const cert = new X509Certificate(roots.at(-1)!)
  assert.equal(cert.ca, true)
  assert.equal(cert.fingerprint256, "D2:6D:2D:02:31:B7:C3:9F:92:CC:73:85:12:BA:54:10:35:19:E4:40:5D:68:B5:BD:70:3E:97:88:CA:8E:CF:31")
  assert.ok(Date.parse(cert.validFrom) <= Date.now() && Date.now() < Date.parse(cert.validTo))
})

test("Дополнительный корень не используется для иных адресов и протоколов", () => {
  for (const url of [
    "https://bank.example.invalid/v2/Init",
    "https://securepay.tinkoff.ru.example.invalid/",
    "https://securepay.tinkoff.ru@example.invalid/",
    "https://securepay.tinkoff.ru:8443/v2/",
    "http://securepay.tinkoff.ru/v2/",
  ]) {
    assert.equal(tbankAgent(new URL(url)), undefined)
  }
})
