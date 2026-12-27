import { NextRequest, NextResponse } from "next/server"
import { expireOverdueUploadDrafts, remindExpiringUploadDrafts } from "@/lib/upload-drafts"
import { wakeNotifications } from "@/lib/notification-outbox"
import { verifyCronSecret } from "@/lib/cron-auth"
import { monitorCron } from "@/lib/monitoring/cron"

export async function GET(request: NextRequest) {
  if (!verifyCronSecret(request, true)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  return monitorCron("upload-drafts-cleanup", async () => {
    const now = new Date()
    const reminders = await remindExpiringUploadDrafts(now)
    if (reminders.length) wakeNotifications(reminders.map(id => "bell:" + id))
    const expired = await expireOverdueUploadDrafts(now.toISOString())
    return NextResponse.json({
      ok: true,
      reminders24h: reminders.length,
      expired: expired.length,
    })
  })
}
