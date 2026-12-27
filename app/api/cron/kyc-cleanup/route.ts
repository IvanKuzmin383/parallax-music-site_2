import { NextRequest, NextResponse } from "next/server"
import { cleanupSettledKycDocuments } from "@/lib/cabinet-kyc"
import { verifyCronSecret } from "@/lib/cron-auth"
import { monitorCron } from "@/lib/monitoring/cron"

export async function GET(request: NextRequest) {
  if (!verifyCronSecret(request, true)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  return monitorCron("kyc-cleanup", async () => {
    try {
      const result = await cleanupSettledKycDocuments({ olderThanHours: 1 })
      const ok = result.failed === 0
      return NextResponse.json({ ok, ...result }, { status: ok ? 200 : 503 })
    } catch {
      console.error("[cron/kyc-cleanup] cleanup failed")
      return NextResponse.json({ error: "cleanup failed" }, { status: 500 })
    }
  })
}
