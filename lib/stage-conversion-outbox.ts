import { randomUUID } from "node:crypto"
import { execute, queryOne } from "./database"
import { stageDeliveryConfig } from "./stage-conversion-visit"
import { checkStageCounter, checkUpload, uploadActivation, type Activation, type DeliveryResult } from "./stage-metrika-api"

type Job = Omit<Activation, "client_id" | "yclid"> & {
  order_id: string
  user_id: string
  state: "pending" | "checking" | "uploaded"
  lease: string
  upload_id: string | null
  attempts: number
  checks: number
}

async function prepare(counter: string) {
  await execute("DELETE FROM stage_conversion_visits WHERE captured_at <= NOW() - INTERVAL '21 days'")
  // Предыдущая покупка без привязки тоже исключает повторную продажу.
  await execute(
    `INSERT INTO stage_conversion_outbox(user_id,order_id,counter_id,goal,milestone,occurred_at,amount)
     SELECT c.user_id, c.order_id, v.counter_id, 'activation_' || c.plan, c.milestone, c.occurred_at, c.total_amount
     FROM stage_conversion_visits v
     JOIN stage_conversion_candidates c USING (order_id)
     WHERE v.counter_id = ? AND NOT EXISTS (
       SELECT 1 FROM stage_conversion_outbox q WHERE q.user_id = c.user_id
     )
     ON CONFLICT DO NOTHING`, [counter]
  )
}

async function claim(counter: string) {
  // Истёкшая аренда после начала отправки требует сверки по маркеру.
  return queryOne<Job>(
    `WITH next_job AS (
       SELECT user_id FROM stage_conversion_outbox
       WHERE counter_id = ? AND state IN ('pending','sending','checking','uploaded') AND available_at <= NOW()
       ORDER BY available_at, user_id LIMIT 1 FOR UPDATE SKIP LOCKED
     )
     UPDATE stage_conversion_outbox q SET
       state = CASE q.state WHEN 'sending' THEN 'checking' ELSE q.state END,
       checks = checks + CASE WHEN q.state = 'pending' THEN 0 ELSE 1 END,
       lease = ?, available_at = NOW() + INTERVAL '2 minutes', updated_at = NOW()
     FROM next_job WHERE q.user_id = next_job.user_id RETURNING q.*`,
    [counter, randomUUID()]
  )
}

async function finish(job: Job, result: DeliveryResult) {
  let { state, reason } = result
  const tries = state === "pending" ? job.attempts : job.checks
  if (state === "pending" && tries >= 7) state = "failed"
  if ((state === "checking" || state === "uploaded") && tries >= 10) {
    state = "review"
    reason = reason ?? "Сверьте статус обработки в Метрике"
  }
  const backoff = Math.min(3600, 60 * 2 ** Math.max(0, tries - 1))
  const delay = Math.min(86400, Math.max(backoff, result.retryAfter || 0))
  await execute(
    `UPDATE stage_conversion_outbox SET state = ?, reason = ?, upload_id = COALESCE(?, upload_id),
       updated_at = NOW(), lease = NULL, available_at = NOW() + ?::int * INTERVAL '1 second'
     WHERE user_id = ? AND lease = ?`,
    [state, reason ?? null, result.uploadId ?? null, delay, job.user_id, job.lease]
  )
  return state
}

async function beginUpload(job: Job) {
  // Проверяем возврат и фактическую оплату заново перед каждой попыткой, включая повтор.
  return queryOne<{ client_id: string | null; yclid: string | null }>(
    `UPDATE stage_conversion_outbox q SET state = 'sending', attempts = attempts + 1
     FROM stage_conversion_visits v JOIN stage_conversion_candidates c USING (order_id)
     WHERE q.lease = ? AND q.order_id = ? AND q.state = 'pending' AND q.available_at > NOW()
       AND q.order_id = v.order_id AND q.counter_id = v.counter_id AND q.user_id = c.user_id
       AND q.goal = 'activation_' || c.plan AND q.milestone = c.milestone AND q.amount = c.total_amount
       AND v.captured_at > NOW() - INTERVAL '21 days'
     RETURNING v.client_id, v.yclid`,
    [job.lease, job.order_id]
  )
}

export async function drainStageConversions() {
  const config = stageDeliveryConfig()
  if (!config) return { enabled: false, results: [] }
  await prepare(config.counter)
  let counterChecked = false
  const results: string[] = []
  const deadline = Date.now() + 30_000
  while (results.length < 10 && Date.now() < deadline) {
    const job = await claim(config.counter)
    if (!job) break
    if (!counterChecked) {
      const problem = await checkStageCounter(config)
      if (problem) {
        results.push(await finish(job, { state: job.state, reason: problem, retryAfter: 300 }))
        return { enabled: true, results, problem }
      }
      counterChecked = true
    }
    if (job.state !== "pending") {
      results.push(await finish(job, await checkUpload(config, job.marker, job.upload_id)))
      continue
    }
    const visit = await beginUpload(job)
    if (!visit) {
      results.push(await finish(job, { state: "cancelled", reason: "Возврат, истечение срока или изменение заказа" }))
      continue
    }
    const result = await uploadActivation(config, { ...job, ...visit })
    results.push(await finish({ ...job, attempts: job.attempts + 1 }, result))
  }
  return { enabled: true, results }
}
