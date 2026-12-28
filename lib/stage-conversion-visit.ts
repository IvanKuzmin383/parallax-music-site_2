import type { NextRequest } from "next/server"
import { execute } from "./database"
import { clickIdPattern, clientIdPattern, stageConversionsEnabled } from "./stage-conversions"

export function stageCounterId() {
  const id = process.env.STAGE_METRIKA_COUNTER_ID?.trim()
  if (!stageConversionsEnabled || !id || !/^[1-9]\d{0,14}$/.test(id)) return null
  return id === process.env.NEXT_PUBLIC_YANDEX_METRIKA_ID?.trim() ? id : null
}

export function stageDeliveryConfig() {
  const counter = stageCounterId()
  const token = process.env.STAGE_METRIKA_TOKEN?.trim()
  return counter && token ? { counter, token } : null
}

export async function recordStageVisit(request: NextRequest, orderId: string) {
  const config = stageDeliveryConfig()
  if (!config) return
  const { counter } = config
  const client = request.cookies.get("pm_client_" + counter)?.value ?? ""
  const click = request.cookies.get("pm_yclid_" + counter)?.value ?? ""
  const clientId = clientIdPattern.test(client) ? client : null
  const yclid = clickIdPattern.test(click) ? click : null
  if (!clientId && !yclid) return

  try {
    await execute(
      "INSERT INTO stage_conversion_visits(order_id,counter_id,client_id,yclid) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
      [orderId, counter, clientId, yclid]
    )
  } catch {
    // Аналитика не должна мешать оплате. Не выводим идентификаторы посетителя.
    console.error("[stage-conversions] Не удалось сохранить привязку визита")
  }
}
