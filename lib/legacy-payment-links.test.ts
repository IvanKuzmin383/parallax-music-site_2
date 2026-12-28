import assert from "node:assert/strict"
import test from "node:test"
import LegacyPlanPage from "../app/pay/[planId]/page"
import LegacyFixPage from "../app/pay/fix/page"
import { sanitizeCabinetNextPath } from "./cabinet-next-path"
import { PLAN_IDS } from "./plan-pricing"

type Query = Record<string, string | string[] | undefined>

function openPage(planId: string, query: Query = {}) {
  const searchParams = Promise.resolve(query)
  return planId === "fix"
    ? LegacyFixPage({ searchParams })
    : LegacyPlanPage({ params: Promise.resolve({ planId }), searchParams })
}

async function expectRedirect(page: Promise<never>, expected: string) {
  await assert.rejects(page, { digest: `NEXT_REDIRECT;replace;${expected};307;` })
}

async function expectSelection(planId: string, query: Query, selection: string) {
  const path = "/cabinet/subscription?" + selection
  const destination = "/cabinet?next=" + encodeURIComponent(path)
  await expectRedirect(openPage(planId, query), destination)
  const next = new URL(destination, "https://example.invalid").searchParams.get("next")
  assert.equal(sanitizeCabinetNextPath(next), path)
}

const unrelated = {
  email: "someone@example.invalid", return: "//other.invalid", next: "/cabinet/finance",
  returnPath: "/cabinet?buy=label", userId: "other", buy: "pro", enableRecurrent: "true",
  consentPublicOffer: "true", totalAmount: "1", purchaseIntent: "extra_slot",
}

test("Старые подписки сохраняют тариф и период через вход, посторонние параметры отбрасываются", async () => {
  for (const id of PLAN_IDS) {
    for (const period of ["month", "year"]) {
      await expectSelection(id, { ...unrelated, period }, `buy=${id}&period=${period}`)
    }
    await expectSelection(id, {}, `buy=${id}&period=year`)
  }
  await expectSelection("start", { period: ["month", "year"] }, "buy=start&period=year")
  await assert.rejects(openPage("unknown"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" })
})

test("Старый Fix сохраняет пакет. Некорректное количество требует ввода в кабинете", async () => {
  await expectSelection("fix", {}, "buy=fix&tracks=5")
  for (const tracks of ["1", "8", "50"]) {
    await expectSelection("fix", { ...unrelated, tracks }, `buy=fix&tracks=${tracks}`)
  }
  for (const tracks of ["", "0", "1.5", "-1", "51", "1&buy=pro", ["3", "5"]]) {
    await expectSelection("fix", { tracks }, "buy=fix&tracks=")
  }
})

test("Старые ссылки банка, включая неполные, открывают только проверку заказа", async () => {
  const id = "9548bd52-6f74-471b-a170-228af05ac810"
  for (const plan of ["fix", ...PLAN_IDS]) {
    for (const payment of ["return", "fail"]) {
      await expectRedirect(
        openPage(plan, { ...unrelated, payment, orderId: id.toUpperCase(), tracks: "4" }),
        `/cabinet?payment=${payment}&orderId=${id}`
      )
    }
    await expectRedirect(openPage(plan, { orderId: id }), `/cabinet?payment=return&orderId=${id}`)
    for (const orderId of [undefined, "xyz", [id, id]]) {
      await expectRedirect(openPage(plan, { orderId, payment: "paid" }), "/cabinet?payment=return")
    }
  }
})
