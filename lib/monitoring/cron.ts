import { execute, normalizePgTimestamptz, query, queryOne } from "../database"
import { cronNames, type CronName } from "./snapshot"

type Start = { id: string; started: string }

// Сбой наблюдения не должен задержать обработчик до таймаута планировщика.
async function bestEffort<T>(name: CronName, work: Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), 1000)
      }),
    ])
  } catch {
    console.error("[cron-health] status unavailable", name)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Вызывается после авторизации. Время запуска публикуется только после завершения.
 * Завершение старого запуска дополняет историю успехов и ошибок, но не меняет
 * результат более нового. Не держим транзакцию во время исполнения задания.
 */
export async function monitorCron<T extends { ok: boolean; errors?: readonly unknown[] }>(
  name: CronName,
  run: () => Promise<T>
): Promise<T> {
  const start = await bestEffort(name, queryOne<Start>(
    "SELECT nextval('cron_health_run_seq')::text AS id, clock_timestamp()::text AS started"
  ))
  let failed = true
  try {
    const result = await run()
    // У биллинга возможен HTTP 200 и ok=true при ошибках отдельных операций.
    failed = !result.ok || Boolean(result.errors?.length)
    return result
  } finally {
    if (start) {
      await bestEffort(name, execute(
        `INSERT INTO cron_health (name, run_id, last_run, last_success, last_failure, failed)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET
           last_success = GREATEST(cron_health.last_success, EXCLUDED.last_success),
           last_failure = GREATEST(cron_health.last_failure, EXCLUDED.last_failure),
           last_run = CASE WHEN EXCLUDED.run_id > cron_health.run_id THEN EXCLUDED.last_run ELSE cron_health.last_run END,
           failed = CASE WHEN EXCLUDED.run_id > cron_health.run_id THEN EXCLUDED.failed ELSE cron_health.failed END,
           run_id = GREATEST(cron_health.run_id, EXCLUDED.run_id)`,
        [name, start.id, start.started, failed ? null : start.started, failed ? start.started : null, failed]
      ))
    }
  }
}

export async function readCronHealth(): Promise<Array<{
  name: string
  lastSuccess: string | null
  lastRun: string
  failed: boolean
}>> {
  const rows = await query<{ name: CronName; last_success: Date | null; last_run: Date; failed: boolean }>(
    "SELECT name, last_success, last_run, failed FROM cron_health WHERE name = ANY(?::text[]) ORDER BY name",
    [cronNames]
  )
  return rows.map(row => ({
    name: row.name,
    lastSuccess: row.last_success ? normalizePgTimestamptz(row.last_success) : null,
    lastRun: normalizePgTimestamptz(row.last_run),
    failed: row.failed,
  }))
}
