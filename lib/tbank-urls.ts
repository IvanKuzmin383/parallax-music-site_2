/** Серверные URL только из окружения приложения, создавшего заказ. */
export function tbankSiteOrigin(env = process.env): string | null {
  const value = env.NEXT_PUBLIC_SITE_URL?.trim()
  if (!value) return null
  try {
    const site = new URL(value)
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(site.hostname)
    if (site.protocol !== "https:" && !(local && site.protocol === "http:")) return null
    if (site.username || site.password || site.pathname !== "/" || site.search || site.hash) return null
    return site.origin
  } catch {
    return null
  }
}

/** Проверяется перед резервом заказа. Не подставлять основной домен при ошибке настройки. */
export function getTbankSiteUrl(): string {
  const origin = tbankSiteOrigin()
  if (!origin) throw new Error("Missing or invalid payment site URL")
  return origin
}

export function getTbankNotificationUrl(): string {
  return getTbankSiteUrl() + "/api/payments/tbank/webhook"
}

/** Возврат только на экраны, которые проверяют статус конкретного заказа. */
export function subscriptionReturnUrls(
  planId: string,
  orderId: string,
  returnPathOverride?: string | null
): { successUrl: string; failUrl: string } {
  const site = getTbankSiteUrl()
  const guest = "/pay/" + encodeURIComponent(planId)
  const cabinet = "/cabinet/subscription"
  const override = returnPathOverride?.trim()
  const configured = override || process.env.TBANK_SUBSCRIPTION_RETURN_URL?.trim()
  const target = new URL(override ? cabinet : guest, site)
  if (configured) {
    try {
      const url = new URL(configured, site)
      if (url.origin === site && !url.username && !url.password &&
          url.pathname.replace(/\/$/, "") === target.pathname) {
        // Не переносить старые идентификаторы, признаки повторной покупки или режим кабинета.
        for (const [key, value] of url.searchParams) {
          if (key.startsWith("utm_")) target.searchParams.set(key, value)
        }
      }
    } catch {
      // Некорректный прежний адрес возврата не влияет на маршрут оплаты.
    }
  }
  target.searchParams.set("payment", "return")
  target.searchParams.set("orderId", orderId)
  const successUrl = target.toString()
  target.searchParams.set("payment", "fail")
  return { successUrl, failUrl: target.toString() }
}
