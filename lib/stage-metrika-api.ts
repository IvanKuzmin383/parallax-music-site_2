import { clickIdPattern, clientIdPattern } from "./stage-conversions"

export type DeliveryConfig = { counter: string; token: string }
export type Activation = {
  goal: string
  marker: string
  occurred_at: Date
  amount: string
  client_id: string | null
  yclid: string | null
}

export type DeliveryResult = {
  state: "pending" | "checking" | "uploaded" | "processed" | "failed" | "review" | "cancelled"
  reason?: string
  uploadId?: string
  retryAfter?: number
}

function request(config: DeliveryConfig, path: string, body?: FormData) {
  return fetch("https://api-metrika.yandex.net/management/v1/counter/" + config.counter + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "OAuth " + config.token },
    body,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  })
}

export async function checkStageCounter(config: DeliveryConfig): Promise<string | null> {
  try {
    const response = await request(config, "")
    if (!response.ok) return "Проверка счётчика, HTTP " + response.status
    const { counter } = await response.json()
    const site = counter?.site2?.site ?? counter?.site
    if (String(counter?.id) !== config.counter || !/^(www\.)?radioy\.ru$/i.test(site)) {
      return "Счётчик не принадлежит radioy.ru"
    }
    return null
  } catch {
    return "Не удалось проверить счётчик"
  }
}

function activationCsv(job: Activation) {
  if (!/^activation_(start|medium|pro|label|fix)$/.test(job.goal) ||
      !/^\d+(\.\d{1,2})?$/.test(job.amount) || Number(job.amount) <= 0) return null
  const time = Math.floor(new Date(job.occurred_at).getTime() / 1000)
  if (!Number.isFinite(time)) return null
  const client = job.client_id && clientIdPattern.test(job.client_id) ? job.client_id : ""
  const click = job.yclid && clickIdPattern.test(job.yclid) ? job.yclid : ""
  if (!client && !click) return null
  const row = [client, click, job.goal, time, job.amount, "RUB"].join(",")
  return "ClientId,Yclid,Target,DateTime,Price,Currency\r\n" + row + "\r\n"
}

type Upload = { id: number; status: string; line_quantity?: number; comment?: string }

function uploadResult(upload?: Upload): DeliveryResult {
  if (!upload || !Number.isSafeInteger(upload.id) || upload.id <= 0) {
    return { state: "checking", reason: "Нет номера загрузки" }
  }
  const uploadId = String(upload.id)
  if (upload.status === "LINKAGE_FAILURE") {
    return { state: "failed", uploadId, reason: "Метрика не сопоставила визит" }
  }
  if (upload.status === "PROCESSED") {
    if (upload.line_quantity === 0) return { state: "failed", uploadId, reason: "Строка не прошла проверку" }
    return { state: "processed", uploadId }
  }
  return { state: "uploaded", uploadId }
}

export async function uploadActivation(config: DeliveryConfig, job: Activation): Promise<DeliveryResult> {
  const csv = activationCsv(job)
  if (!csv) return { state: "failed", reason: "Проверьте сумму, цель и идентификатор визита" }
  const body = new FormData()
  body.set("file", new Blob([csv], { type: "text/csv;charset=utf-8" }), "activation.csv")
  try {
    const response = await request(config, "/offline_conversions/upload?comment=" + job.marker, body)
    if (response.ok) return uploadResult((await response.json()).uploading)
    const reason = "Отправка, HTTP " + response.status
    if (response.status === 429) {
      return { state: "pending", reason, retryAfter: Number(response.headers.get("retry-after")) || 0 }
    }
    if (response.status >= 500 || response.status === 408) return { state: "checking", reason }
    return { state: "failed", reason }
  } catch (error) {
    const code = error instanceof Error ? (error.cause as NodeJS.ErrnoException | undefined)?.code : undefined
    if (code && ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"].includes(code)) {
      return { state: "pending", reason: "Не удалось подключиться к Метрике" }
    }
    // Ответ мог потеряться после приёма файла. Запрещаем повторный POST до сверки.
    return { state: "checking", reason: "Не получено подтверждение загрузки" }
  }
}

export async function checkUpload(
  config: DeliveryConfig, marker: string, uploadId: string | null
): Promise<DeliveryResult> {
  const state = uploadId ? "uploaded" : "checking"
  try {
    const path = uploadId ? "/uploading/" + uploadId : "/uploadings"
    const response = await request(config, "/offline_conversions" + path)
    if (!response.ok) return { state, reason: "Сверка, HTTP " + response.status }
    const data = await response.json()
    if (uploadId) {
      if (String(data.uploading?.id) !== uploadId) return { state, reason: "Не совпал номер загрузки" }
      return uploadResult(data.uploading)
    }
    const match = data.uploadings.find((item: Upload) => item.comment === marker)
    if (match) return uploadResult(match)
    return { state, reason: "Загрузка пока не найдена в Метрике" }
  } catch {
    return { state, reason: "Не удалось сверить загрузку" }
  }
}
