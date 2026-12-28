import { NextResponse } from "next/server"
import { verifyCronSecret } from "@/lib/cron-auth"
import { stageConversionsEnabled } from "@/lib/stage-conversions"
import { drainStageConversions } from "@/lib/stage-conversion-outbox"

export async function POST(request: Request) {
  if (!stageConversionsEnabled) return new NextResponse(null, { status: 404 })
  if (!verifyCronSecret(request)) return new NextResponse(null, { status: 401 })
  try {
    const report = await drainStageConversions()
    const failed = report.problem || report.results.some(state => state === "failed" || state === "review")
    return NextResponse.json(report, { status: failed ? 503 : 200 })
  } catch {
    console.error("[stage-conversions] Очередь недоступна")
    return NextResponse.json({ error: "Очередь недоступна" }, { status: 503 })
  }
}
