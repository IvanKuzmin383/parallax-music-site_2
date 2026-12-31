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

/** Проверяем адрес текущего приложения при каждом запуске, независимо от Host и ключей терминала. */
export function isTbankAutopayAllowed(): boolean {
  const origin = tbankSiteOrigin()
  if (!origin) return false
  const host = new URL(origin).hostname.replace(/\.+$/, "")
  return host !== "radioy.ru" && !host.endsWith(".radioy.ru")
}

export const TBANK_AUTOPAY_DISABLED = "Автопродление отключено для этого окружения"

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
export function subscriptionReturnUrls(orderId: string): { successUrl: string; failUrl: string } {
  const target = new URL("/cabinet/subscription", getTbankSiteUrl())
  target.searchParams.set("payment", "return")
  target.searchParams.set("orderId", orderId)
  const successUrl = target.toString()
  target.searchParams.set("payment", "fail")
  return { successUrl, failUrl: target.toString() }
}
