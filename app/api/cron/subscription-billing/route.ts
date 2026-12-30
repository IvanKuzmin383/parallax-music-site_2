import { NextRequest, NextResponse } from "next/server"
import { runSubscriptionBilling, subscriptionBillingBlock } from "@/lib/subscription-billing"
import { verifyCronSecret } from "@/lib/cron-auth"
import { monitorCron } from "@/lib/monitoring/cron"

export async function POST(request: NextRequest) {
  if (!verifyCronSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const blocked = subscriptionBillingBlock()
  if (blocked) return NextResponse.json(blocked, { status: 403 })
  const result = await monitorCron("subscription-billing", runSubscriptionBilling)
  return NextResponse.json(result, { status: result.ok ? 200 : 403 })
}
