import { getPool, queryOne } from "../database"
import { missingAutopayCalendarYear } from "../business-days-ru"
import { countUndeliveredForms } from "../notification-outbox"
import { isMaintenanceModeEnabled } from "../maintenance"
import { readCronHealth } from "./cron"
import { readDiskHealth } from "./disks"
import { readBoundedPaymentHealth } from "./payments"
import { snapshotSchema, type Snapshot } from "./snapshot"

async function readNotificationHealth() {
  const counts = await queryOne<{ failed: number; delayed: number; ready: number }>(
    `SELECT
       (SELECT COUNT(*)::int FROM notification_outbox
        WHERE status = 'failed' AND finished_at >= NOW() - INTERVAL '15 minutes') AS failed,
       (SELECT COUNT(*)::int FROM notification_outbox
        WHERE status = 'pending' AND available_at <= NOW()) AS ready,
       (SELECT COUNT(*)::int FROM notification_outbox
        WHERE status = 'pending' AND available_at < NOW() - INTERVAL '5 minutes') AS delayed`
  )
  if (!counts) throw new Error("Missing counts")
  return { ...counts, forms: await countUndeliveredForms() }
}

async function readCleanupReview() {
  const data = await queryOne<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM ai_mastering_uploads
     WHERE (reason IS NOT NULL AND cleanup_after IS NULL)
        OR (reason IS NULL AND created_at < NOW() - INTERVAL '24 hours')`
  )
  if (!data) throw new Error("Missing count")
  return data.total
}

// Не накапливать новые проверки при зависшем запросе или недоступном сетевом томе.
function probe<T>(work: () => Promise<T>, timeout: number) {
  let running: Promise<T | null> | undefined
  return async () => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      running ??= Promise.resolve().then(work).catch(() => null).finally(() => { running = undefined })
      return await Promise.race([
        running,
        new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), timeout) }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
}

const disks = probe(readDiskHealth, 3000)
const ping = probe(async () => {
  const result = await getPool().query("SELECT 1 AS alive")
  return result.rows[0]?.alive === 1
}, 3000)
const crons = probe(readCronHealth, 4000)
const notifications = probe(readNotificationHealth, 4000)
const cleanup = probe(readCleanupReview, 4000)
const payments = probe(() => readBoundedPaymentHealth(60, 10), 6000)

export async function collectHealth(deep: boolean): Promise<Snapshot> {
  const [diskStats, connected] = await Promise.all([disks(), ping()])
  const [cronStats, notificationStats, paymentStats, cleanupStats] = await Promise.all([
    connected ? crons() : null,
    connected ? notifications() : null,
    connected && deep ? payments() : null,
    connected && deep ? cleanup() : null,
  ])
  const now = new Date()
  return snapshotSchema.parse({
    version: 1, at: now.getTime(), database: Boolean(connected),
    missingAutopayCalendarYear: missingAutopayCalendarYear(now),
    maintenance: isMaintenanceModeEnabled(),
    disks: diskStats, crons: cronStats, notifications: notificationStats,
    ...(deep ? { payments: paymentStats, cleanupReview: cleanupStats } : {}),
  })
}
