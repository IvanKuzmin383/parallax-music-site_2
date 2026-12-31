import { NextRequest, NextResponse } from "next/server"
import { getAdminToken, verifySession } from "@/lib/auth"
import { getAudioReadiness } from "@/lib/release-audio-readiness"

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!verifySession(getAdminToken(request))) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  }
  const { id } = await params
  const result = await getAudioReadiness(id)
  if (!result) return NextResponse.json({ error: "Трек не найден" }, { status: 404 })
  return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } })
}
