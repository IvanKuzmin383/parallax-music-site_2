import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { respondWithServiceInterest } from "@/lib/cabinet-service-interest"

/**
 * Сбор интереса к "Депонированию": деньги не списываются.
 */
export async function POST(request: NextRequest) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  }

  const user = await getCabinetUserByEmail(session.email)
  if (!user) {
    return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })
  }

  // Кнопка интереса может быть отправлена без дополнительных полей.
  let body: Record<string, unknown> = {}
  try {
    const text = await request.text()
    const parsed: unknown = text.trim() ? JSON.parse(text) : {}
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Неверная форма заявки" }, { status: 400 })
    }
    body = parsed as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Неверный JSON" }, { status: 400 })
  }
  const trackTitle = typeof body.trackTitle === "string" ? body.trackTitle.trim() : ""
  const trackLink = typeof body.trackLink === "string" ? body.trackLink.trim() : ""
  const comment = typeof body.comment === "string" ? body.comment.trim() : ""

  return respondWithServiceInterest({
    userId: user.id,
    service: "deposit",
    trackTitle,
    trackLink,
    comment,
  })
}
