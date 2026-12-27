import { NextRequest, NextResponse } from "next/server"
import { getCabinetSession, getCabinetToken } from "@/lib/cabinet-auth"

/** Старый вызов без WAV не может подтвердить доступность результата. */
export async function POST(request: NextRequest) {
  if (!getCabinetSession(getCabinetToken(request))) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  }
  return NextResponse.json({
    error: "Обновите страницу мастеринга. Скачивание учитывается при сохранении WAV.",
  }, { status: 410 })
}
