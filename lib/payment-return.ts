const ORDER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isPaymentOrderId(value: string) {
  return ORDER_ID_RE.test(value)
}

function singleOrderId(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? (value.length === 1 ? value[0] : "") : value
  const id = raw?.trim() ?? ""
  return isPaymentOrderId(id) ? id.toLowerCase() : ""
}

type LegacyPaymentQuery = Record<string, string | string[] | undefined>

/** Старые ссылки банка могут прийти уже после отключения гостевого оформления. */
export function legacyPaymentReturnHref({ payment, orderId }: LegacyPaymentQuery): string | null {
  if (payment === undefined && orderId === undefined) return null
  const params = new URLSearchParams({ payment: payment === "fail" ? "fail" : "return" })
  const id = singleOrderId(orderId)
  if (id) params.set("orderId", id)
  return `/cabinet?${params}`
}

/** Обе ссылки банка запускают одну проверку. Даже неполная ссылка не должна открывать новую оплату. */
export function readPaymentReturn(params: Pick<URLSearchParams, "has" | "getAll">) {
  if (!params.has("payment")) return null
  return { orderId: singleOrderId(params.getAll("orderId")) }
}

export function cabinetPaymentContinueHref(pathname: string, search: string) {
  const params = new URLSearchParams(search)
  for (const key of ["payment", "orderId", "fix", "buy", "topup", "withdraw"]) params.delete(key)
  const query = params.toString()
  return query ? `${pathname}?${query}` : pathname
}

export type PaymentCheck =
  | { status: "paid"; orderType?: string }
  | { status: "failed" | "waiting" | "unavailable" | "invalid" }

export function paymentPurchaseType(result: PaymentCheck) {
  if (result.status !== "paid") return null
  const { orderType } = result
  return orderType === "subscription" || orderType === "fix_pack" ? orderType : null
}

function readStatus(data: unknown, orderId: string, cabinet: boolean): PaymentCheck {
  if (!data || typeof data !== "object") return { status: "unavailable" }
  const value = data as Record<string, unknown>
  // В личном кабинете ответ содержит дополнительные поля для сверки с текущим заказом.
  if ((cabinet || "orderId" in value) && value.orderId !== orderId) {
    return { status: "unavailable" }
  }
  if ((cabinet || "paid" in value) && value.paid !== (value.status === "paid")) {
    return { status: "unavailable" }
  }
  if (value.status === "paid") {
    const orderType = typeof value.orderType === "string" ? value.orderType : undefined
    return { status: "paid", orderType }
  }
  if (value.status === "failed") return { status: "failed" }
  return { status: value.status === "pending" ? "waiting" : "unavailable" }
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(finish, ms)
    function finish() {
      clearTimeout(timer)
      signal.removeEventListener("abort", finish)
      resolve()
    }
    signal.addEventListener("abort", finish, { once: true })
  })
}

/** Повторяется только GET статуса существующего заказа. Остановка проверки не меняет статус заказа. */
export async function pollPaymentReturn(
  orderId: string,
  cabinet: boolean,
  signal: AbortSignal,
  { request = fetch, attempts = 30, intervalMs = 2000, timeoutMs = 8000 } = {},
): Promise<PaymentCheck> {
  if (!isPaymentOrderId(orderId)) return { status: "invalid" }
  const api = cabinet ? "/api/cabinet/payments/order-status" : "/api/payments/order-status"
  let result: PaymentCheck = { status: "unavailable" }
  let errors = 0
  for (let i = 0; i < attempts && !signal.aborted; i++) {
    if (i > 0) await pause(intervalMs, signal)
    if (signal.aborted) break
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal.addEventListener("abort", abort, { once: true })
    const timer = setTimeout(abort, timeoutMs)
    try {
      const response = await request(`${api}?orderId=${encodeURIComponent(orderId)}`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      })
      if ([400, 401, 403, 429].includes(response.status)) return { status: "unavailable" }
      result = response.ok ? readStatus(await response.json(), orderId, cabinet) : { status: "unavailable" }
    } catch {
      result = { status: "unavailable" }
    } finally {
      clearTimeout(timer)
      signal.removeEventListener("abort", abort)
    }
    if (controller.signal.aborted) return { status: "unavailable" }
    if (result.status === "paid" || result.status === "failed") return result
    errors = result.status === "unavailable" ? errors + 1 : 0
    if (errors >= 3) break
  }
  return result
}
