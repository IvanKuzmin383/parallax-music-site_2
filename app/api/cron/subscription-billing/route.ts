import { NextRequest, NextResponse } from "next/server"
import { runSubscriptionBilling } from "@/lib/subscription-billing"
import { verifyCronSecret } from "@/lib/cron-auth"
import { monitorCron } from "@/lib/monitoring/cron"

export async function POST(request: NextRequest) {
  if (!verifyCronSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const result = await monitorCron("subscription-billing", runSubscriptionBilling)
  return NextResponse.json(result)
}
