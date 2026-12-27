import { NextResponse } from "next/server"
import { verifyCronSecret } from "@/lib/cron-auth"
import { monitorCron } from "@/lib/monitoring/cron"
import { retryMasteringCleanup } from "@/lib/ai-mastering-uploads"

export async function POST(request: Request) {
  if (!verifyCronSecret(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  return monitorCron("ai-mastering-cleanup", async () => {
    try {
      const result = await retryMasteringCleanup()
      const ok = result.failed === 0 && result.review === 0
      return NextResponse.json({ ok, ...result }, { status: ok ? 200 : 503 })
    } catch {
      return NextResponse.json({ error: "Не удалось выполнить очистку" }, { status: 500 })
    }
  })
}
