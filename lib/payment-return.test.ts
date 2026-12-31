import test from "node:test"
import assert from "node:assert/strict"
import {
  cabinetPaymentContinueHref,
  paymentPurchaseType,
  pollPaymentReturn,
  readPaymentReturn,
} from "./payment-return"

const id = "39b29cab-6c76-4972-98ff-ee415db5d98b"
const status = (state: string, orderType = "subscription") =>
  Response.json({ orderId: id, orderType, status: state, paid: state === "paid" })

async function check(responses: Array<Response | Error>, cabinet = false) {
  const calls: Array<[string, string | undefined, string | undefined]> = []
  const result = await pollPaymentReturn(id, cabinet, new AbortController().signal, {
    attempts: responses.length,
    intervalMs: 0,
    request: async (url, init) => {
      const response = responses[calls.length]
      calls.push([String(url), init?.method, init?.cache])
      if (response instanceof Error) throw response
      return response
    },
  })
  const api = cabinet ? "/api/cabinet/payments/order-status" : "/api/payments/order-status"
  for (const call of calls) assert.deepEqual(call, [`${api}?orderId=${id}`, "GET", "no-store"])
  return { result, count: calls.length }
}

test("обе ссылки банка запускают одинаковую проверку, в том числе при долгом ожидании", async () => {
  for (const hint of ["fail", "return"]) {
    const params = new URLSearchParams({ payment: hint, orderId: id })
    assert.deepEqual(readPaymentReturn(params), { orderId: id })
  }
  const { result, count } = await check([
    status("pending"), status("pending"), status("pending"), status("pending"),
    Response.json({ status: "paid", orderType: "fix_pack" }), status("failed"),
  ])
  assert.equal(count, 5)
  assert.equal(result.status, "paid")
  assert.equal(paymentPurchaseType(result), "fix_pack")
})

test("пустая, повреждённая или неоднозначная ссылка не открывает оплату и не вызывает API", async () => {
  assert.equal(readPaymentReturn(new URLSearchParams("buy=fix")), null)
  for (const query of ["payment=fail", "payment=return&orderId=bad", `payment=fail&orderId=${id}&orderId=${id}`]) {
    const current = readPaymentReturn(new URLSearchParams(query))
    assert.ok(current)
    assert.deepEqual(current, { orderId: "" })
    let called = false
    const result = await pollPaymentReturn(current.orderId, false, new AbortController().signal, {
      request: async () => {
        called = true
        return status("paid")
      },
    })
    assert.equal(called, false)
    assert.equal(result.status, "invalid")
  }
})

test("после таймера ожидания повторная проверка читает тот же заказ, без новой оплаты", async () => {
  const waiting = await check([status("pending"), status("pending")], true)
  assert.equal(waiting.result.status, "waiting")
  assert.equal(paymentPurchaseType(waiting.result), null)
  const paid = await check([status("paid")], true)
  assert.equal(paid.result.status, "paid")
  assert.equal(paymentPurchaseType(paid.result), "subscription")
  const wallet = await check([status("paid", "wallet_topup")], true)
  assert.equal(wallet.result.status, "paid")
  assert.equal(paymentPurchaseType(wallet.result), null)
})

test("только явный failed в успешном ответе завершает проверку с отказом", async () => {
  const { result, count } = await check([status("failed"), status("paid")], true)
  assert.equal(count, 1)
  assert.equal(result.status, "failed")
  assert.equal(paymentPurchaseType(result), null)
  assert.equal((await check([status("paid")], true)).result.status, "paid")
})

test("ошибки HTTP, сети, JSON и противоречивые ответы не подтверждают успех или отказ", async () => {
  for (const response of [
    ...[400, 401, 403, 404, 429, 500].map(code => Response.json({ status: "failed" }, { status: code })),
    Response.json({ status: "paid" }, { status: 503 }),
    new Error("offline"), new Response("html"), Response.json(null),
    Response.json({ status: "unknown" }), Response.json({ status: "paid", paid: false }),
    Response.json({ status: "failed", paid: true }), Response.json({ status: "paid", orderId: "other" }),
  ]) {
    const { result } = await check([response])
    assert.equal(result.status, "unavailable")
    assert.equal(paymentPurchaseType(result), null)
  }
  const mismatch = await check([Response.json({ status: "paid", paid: true, orderId: "other" })], true)
  assert.equal(mismatch.result.status, "unavailable")
  const recovered = await check([new Error("offline"), new Response("", { status: 404 }), status("paid")])
  assert.equal(recovered.result.status, "paid")
})

test("зависший запрос прерывается, ответ после отмены проверки игнорируется", async () => {
  const controller = new AbortController()
  const timeout = await pollPaymentReturn(id, true, controller.signal, {
    timeoutMs: 5,
    request: (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("timeout")), { once: true })
    }),
  })
  assert.equal(timeout.status, "unavailable")
  const stale = await pollPaymentReturn(id, true, controller.signal, {
    request: async () => {
      controller.abort()
      return status("paid")
    },
  })
  assert.equal(stale.status, "unavailable")
})

test("после подтверждения не открываем повторную покупку, сохраняем шаг и режим страницы", () => {
  const query = `payment=return&orderId=${id}&fix=1&buy=fix&topup=1&withdraw=1`
  assert.equal(cabinetPaymentContinueHref("/cabinet/subscription", query), "/cabinet/subscription")
  assert.equal(cabinetPaymentContinueHref("/cabinet/upload", query + "&step=3&mode=create"), "/cabinet/upload?step=3&mode=create")
})
