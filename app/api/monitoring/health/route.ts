import { timingSafeEqual } from "node:crypto"
import { collectHealth } from "@/lib/monitoring/collect"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" }

function authorized(request: Request) {
  const key = process.env.MONITOR_SECRET?.trim()
  if (!key || key.length < 32 || key === process.env.CRON_SECRET?.trim()) return false
  const actual = Buffer.from(request.headers.get("authorization") ?? "")
  const expected = Buffer.from("Bearer " + key)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export async function GET(request: Request) {
  if (!authorized(request)) return new Response(null, { status: 401, headers })
  try {
    const deep = new URL(request.url).searchParams.get("payments") === "1"
    return Response.json(await collectHealth(deep), { headers })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
