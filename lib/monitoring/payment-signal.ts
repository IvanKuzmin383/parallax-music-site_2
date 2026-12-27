import { execute } from "../database"

/** Первое наблюдение каждого события. Сбой мониторинга не меняет результат оплаты. */
export async function recordPaymentSignal(orderId: string, signal: "failed" | "confirmed"): Promise<void> {
  const field = signal === "failed" ? "failed_at" : "confirmed_at"
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      execute(
        `INSERT INTO payment_health (order_id, ${field})
         SELECT id, statement_timestamp() FROM orders WHERE id = ?
         ON CONFLICT (order_id) DO UPDATE SET ${field} = EXCLUDED.${field}
         WHERE payment_health.${field} IS NULL`,
        [orderId]
      ),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 500) }),
    ])
  } catch {
    console.error("[payment-health] signal unavailable")
  } finally {
    clearTimeout(timer)
  }
}
