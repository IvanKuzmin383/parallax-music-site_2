import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { beginWalletCheckout } from "@/lib/wallet-checkout"
import { createOrder } from "@/lib/orders"
import { getServicePriceRub } from "@/lib/service-prices"
import {
  VIDEO_DIRECTION_OPTIONS,
  videoDirectionLabel,
  type VideoDirectionValue,
} from "@/lib/yandex-videoshot-mode"
import {
  couponServiceDetailsFromPricing,
  resolveCouponPricingFromBody,
} from "@/lib/cabinet-coupon-apply"

const CONTACT_TYPE_VALUES = new Set(["telegram", "vk", "max"])
const DIRECTION_VALUES = new Set<string>(VIDEO_DIRECTION_OPTIONS.map((o) => o.value))
const PAYMENT_DESCRIPTION = "Создание видеошота для Яндекс Музыки"

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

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

  const raw = body as Record<string, unknown>
  const trackTitle = typeof raw.trackTitle === "string" ? raw.trackTitle.trim() : ""
  const comment = typeof raw.comment === "string" ? raw.comment.trim() : ""
  const isrc =
    typeof raw.isrc === "string" ? raw.isrc.trim().toUpperCase() : ""
  const upc = typeof raw.upc === "string" ? raw.upc.trim().toUpperCase() : ""
  const contactType = typeof raw.contactType === "string" ? raw.contactType.trim().toLowerCase() : ""
  const contactValue = typeof raw.contactValue === "string" ? raw.contactValue.trim() : ""
  const directionRaw =
    typeof raw.videoDirection === "string" ? raw.videoDirection.trim().toLowerCase() : "team"
  const referencesUrl =
    typeof raw.referencesUrl === "string" ? raw.referencesUrl.trim() : ""

  if (!trackTitle || trackTitle.length < 2) {
    return NextResponse.json(
      { error: "Укажите ссылку на трек или демо" },
      { status: 400 },
    )
  }
  if (trackTitle.includes("://") && !isHttpUrl(trackTitle)) {
    return NextResponse.json(
      { error: "Укажите корректную ссылку на трек или демо (http/https)" },
      { status: 400 },
    )
  }
  if (!isrc) {
    return NextResponse.json({ error: "Укажите ISRC трека" }, { status: 400 })
  }
  if (isrc.length > 32) {
    return NextResponse.json({ error: "ISRC не длиннее 32 символов" }, { status: 400 })
  }
  if (!upc) {
    return NextResponse.json({ error: "Укажите UPC релиза" }, { status: 400 })
  }
  if (upc.length > 32) {
    return NextResponse.json({ error: "UPC не длиннее 32 символов" }, { status: 400 })
  }
  if (comment.length < 2) {
    return NextResponse.json(
      { error: "Добавьте пожелания или напишите 'На ваш вкус'" },
      { status: 400 },
    )
  }
  if (!DIRECTION_VALUES.has(directionRaw)) {
    return NextResponse.json({ error: "Выберите направление видеоряда" }, { status: 400 })
  }
  if (referencesUrl && !isHttpUrl(referencesUrl)) {
    return NextResponse.json(
      { error: "Укажите корректную ссылку на исходники или референсы (http/https)" },
      { status: 400 },
    )
  }
  if (!CONTACT_TYPE_VALUES.has(contactType)) {
    return NextResponse.json({ error: "Выберите корректный контакт для связи" }, { status: 400 })
  }
  if (!contactValue || contactValue.length < 2) {
    return NextResponse.json({ error: "Укажите контакт для связи" }, { status: 400 })
  }

  const videoDirection = videoDirectionLabel(directionRaw as VideoDirectionValue)
  const priceRub = await getServicePriceRub("yandex_videoshot_creation")
  const priced = await resolveCouponPricingFromBody({
    userId: user.id,
    orderType: "yandex_videoshot_creation",
    amountRub: priceRub,
    body: raw,
  })
  const checkout = await beginWalletCheckout(user.id, "yandex_videoshot_creation", raw, priced)
  if ("response" in checkout) return checkout.response

  const isTelegram = contactType === "telegram"
  const order = await createOrder({
    orderType: "yandex_videoshot_creation",
    userId: user.id,
    tracksCount: 1,
    totalAmount: priced.amountRub.toFixed(2),
    contactEmail: isTelegram ? undefined : `${contactType}: ${contactValue}`,
    contactTelegram: isTelegram ? contactValue : undefined,
    serviceDetails: {
      trackTitle,
      comment,
      isrc,
      upc,
      videoDirection,
      referencesUrl: referencesUrl || undefined,
      contactType,
      contactValue,
      ...couponServiceDetailsFromPricing(priced),
    },
  })

  return checkout.pay(order)
}
