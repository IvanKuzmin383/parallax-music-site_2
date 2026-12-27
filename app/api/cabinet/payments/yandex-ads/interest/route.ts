import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { respondWithServiceInterest } from "@/lib/cabinet-service-interest"
import { getYandexAdsObject, isYandexAdsObjectId } from "@/lib/yandex-ads-campaign"
import { formatServicePriceCardLabel, getResolvedServicePrice } from "@/lib/service-prices"

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

/**
 * Заявка на продвижение в Яндекс Директ: деньги не списываются.
 * Точная стоимость работы и рекламный бюджет согласуются перед оплатой.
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
  const objectRaw =
    typeof raw.promotionObject === "string" ? raw.promotionObject.trim() : ""
  const budgetRaw = typeof raw.budget === "string" ? raw.budget.trim() : ""
  const comment = typeof raw.comment === "string" ? raw.comment.trim() : ""
  const contactValue =
    typeof raw.contactValue === "string" ? raw.contactValue.trim() : ""

  if (!trackTitle || trackTitle.length > 150) {
    return NextResponse.json(
      { error: "Заполните название проекта, ссылку и контакт для связи" },
      { status: 400 }
    )
  }
  if (!trackLink || !isHttpUrl(trackLink)) {
    return NextResponse.json(
      { error: "Укажите корректную ссылку, начинающуюся с https:// или http://" },
      { status: 400 }
    )
  }
  if (!isYandexAdsObjectId(objectRaw)) {
    return NextResponse.json({ error: "Выберите объект продвижения" }, { status: 400 })
  }
  if (comment.length > 2000) {
    return NextResponse.json({ error: "Комментарий слишком длинный" }, { status: 400 })
  }
  if (contactValue.length > 200) {
    return NextResponse.json({ error: "Контакт слишком длинный" }, { status: 400 })
  }

  let budgetLabel = "Обсудим отдельно"
  if (budgetRaw) {
    const budgetNum = Number(budgetRaw.replace(/\s/g, "").replace(",", "."))
    if (!Number.isFinite(budgetNum) || !Number.isInteger(budgetNum) || budgetNum <= 0) {
      return NextResponse.json(
        {
          error:
            "Укажите рекламный бюджет целым положительным числом или оставьте поле пустым",
        },
        { status: 400 }
      )
    }
    budgetLabel = `${budgetNum.toLocaleString("ru-RU")} ₽`
  }

  const object = getYandexAdsObject(objectRaw)
  const workPrice = formatServicePriceCardLabel(await getResolvedServicePrice("yandex_ads"))

  return respondWithServiceInterest({
    userId: user.id,
    service: "yandex-ads",
    trackTitle,
    trackLink,
    comment,
    promotionObject: `${object.title} (${object.id})`,
    budget: budgetLabel,
    contact: contactValue,
    price: workPrice,
  })
}
