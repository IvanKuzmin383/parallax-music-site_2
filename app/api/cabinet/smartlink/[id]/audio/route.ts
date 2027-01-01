import { NextRequest, NextResponse } from "next/server"
import { getCabinetSession, getCabinetToken } from "@/lib/cabinet-auth"
import { resolveCabinetSmartlinkContext } from "@/lib/cabinet-smartlink"
import { findSmartlinkPreview, previewResponse } from "@/lib/smartlink-preview-audio"

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = getCabinetSession(getCabinetToken(request))
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  const { id } = await params
  const ctx = await resolveCabinetSmartlinkContext(id, session.email)
  if (ctx) {
    const file = await findSmartlinkPreview({
      trackId: "tr-" + ctx.track.id, sourceWavPath: ctx.track.audioPath, startSec: ctx.theme.previewAudioStartSec,
    }).catch(() => null)
    if (file) return previewResponse(file, request)
  }
  return NextResponse.json({ error: "Отрывок не найден" }, { status: 404 })
}
