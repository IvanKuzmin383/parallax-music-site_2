import { NextRequest, NextResponse } from "next/server"
import { getAdminToken, verifySession } from "@/lib/auth"
import { query, queryOne } from "@/lib/database"
import { milestones, stageConversionsEnabled } from "@/lib/stage-conversions"
import { stageDeliveryConfig } from "@/lib/stage-conversion-visit"

function checkAccess(request: NextRequest) {
  if (!stageConversionsEnabled) return new NextResponse(null, { status: 404 })
  if (!verifySession(getAdminToken(request))) return new NextResponse(null, { status: 401 })
}

export async function GET(request: NextRequest) {
  const denied = checkAccess(request)
  if (denied) return denied
  const rule = await queryOne("SELECT id, milestone FROM stage_conversion_rules ORDER BY id DESC LIMIT 1")
  const counter = stageDeliveryConfig()?.counter ?? null
  const counts = await query(`SELECT c.plan, c.milestone, count(*)::int AS total,
      count(v.order_id)::int AS attributed
    FROM stage_conversion_candidates c
    LEFT JOIN stage_conversion_visits v ON v.order_id = c.order_id AND v.counter_id = ?
    GROUP BY c.plan, c.milestone ORDER BY c.plan, c.milestone`, [counter])
  const journal = await query(`SELECT q.order_id, q.goal, q.milestone, q.state, q.attempts, q.upload_id, q.marker,
      q.reason, q.updated_at, q.occurred_at, q.available_at, q.counter_id, f.order_id IS NOT NULL AS refunded
    FROM stage_conversion_outbox q
    JOIN orders o ON o.id = q.order_id
    LEFT JOIN stage_conversion_refunds f ON f.order_id = q.order_id AND f.payment_id = o.payment_id
    ORDER BY q.updated_at DESC, q.order_id LIMIT 50`)
  return NextResponse.json({ rule, counts, journal, counter }, { headers: { "Cache-Control": "no-store" } })
}

export async function POST(request: NextRequest) {
  const denied = checkAccess(request)
  if (denied) return denied
  if (request.headers.get("content-type") !== "application/json") return new NextResponse(null, { status: 415 })
  const data = await request.json().catch(() => null)
  if (typeof data?.milestone !== "string" || !Object.hasOwn(milestones, data.milestone)) {
    return new NextResponse(null, { status: 400 })
  }
  const rule = await queryOne(
    "INSERT INTO stage_conversion_rules (milestone) VALUES (?) RETURNING id, milestone",
    [data.milestone]
  )
  return NextResponse.json(rule)
}
