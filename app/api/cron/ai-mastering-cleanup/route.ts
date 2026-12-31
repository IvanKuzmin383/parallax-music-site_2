import { NextResponse } from "next/server"
import { verifyCronSecret } from "@/lib/cron-auth"
import { monitorCron } from "@/lib/monitoring/cron"
import { retryMasteringCleanup } from "@/lib/ai-mastering-uploads"
import { purgeExpiredToolsMasteringFiles } from "@/lib/tools-mastering-cleanup"

export async function POST(request: Request) {
  if (!verifyCronSecret(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  return monitorCron("ai-mastering-cleanup", async () => {
    const [orders, files] = await Promise.allSettled([
      retryMasteringCleanup(),
      purgeExpiredToolsMasteringFiles(),
    ])
    const ai = orders.status === "fulfilled" ? orders.value : null
    const online = files.status === "fulfilled" ? files.value : null
    const ok = ai?.failed === 0 && ai.review === 0 && online?.failed === 0 && online.retrying === 0
    // Сохраняем прежние поля AI для существующего планировщика. null означает сбой самой проверки.
    return NextResponse.json({ ok, ...ai, ai, online }, { status: ok ? 200 : 503 })
  })
}
