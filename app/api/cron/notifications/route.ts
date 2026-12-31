import { NextResponse } from "next/server"
import { verifyCronSecret } from "@/lib/cron-auth"
import { monitorCron } from "@/lib/monitoring/cron"
import { countUndeliveredForms, drainNotifications } from "@/lib/notification-outbox"

export async function POST(request: Request) {
  if (!verifyCronSecret(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  return monitorCron("notifications", async () => {
    try {
      const { counts } = await drainNotifications({ batches: 8 })
      const undeliveredForms = await countUndeliveredForms()
      const ok = counts.failed === 0 && undeliveredForms === 0
      return NextResponse.json({ ok, ...counts, undeliveredForms }, { status: ok ? 200 : 503 })
    } catch {
      console.error("[cron/notifications] queue unavailable")
      return NextResponse.json({ ok: false }, { status: 503 })
    }
  })
}
