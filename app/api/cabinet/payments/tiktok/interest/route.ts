import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { respondWithServiceInterest } from "@/lib/cabinet-service-interest"
import { formatServicePriceCardLabel, getResolvedServicePrice } from "@/lib/service-prices"

/**
 * Заявка на "TikTok / Блогеры": деньги не списываются.
 * Клиент указывает бюджет - подбор размещения обсуждается отдельно.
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

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Неверный JSON" }, { status: 400 })
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Неверная форма заявки" }, { status: 400 })
  }
  const raw = body as Record<string, unknown>
  const trackTitle = typeof raw.trackTitle === "string" ? raw.trackTitle.trim() : ""
  const trackLink = typeof raw.trackLink === "string" ? raw.trackLink.trim() : ""
  const budget = typeof raw.budget === "string" ? raw.budget.trim() : ""
  const comment = typeof raw.comment === "string" ? raw.comment.trim() : ""

  if (!trackTitle) {
    return NextResponse.json({ error: "Укажите название релиза или проекта" }, { status: 400 })
  }
  if (!budget) {
    return NextResponse.json({ error: "Укажите бюджет" }, { status: 400 })
  }

  const fromPrice = formatServicePriceCardLabel(await getResolvedServicePrice("tiktok"))
  return respondWithServiceInterest({
    userId: user.id,
    service: "tiktok",
    trackTitle,
    trackLink,
    comment,
    budget,
    price: fromPrice,
  })
}
