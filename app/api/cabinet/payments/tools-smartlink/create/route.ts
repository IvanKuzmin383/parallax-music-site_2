import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { getSmartlinkById, isReleaseBoundSmartlink, isSmartlinkPubliclyActive } from "@/lib/cabinet-smartlinks"
import { beginWalletCheckout } from "@/lib/wallet-checkout"
import { createOrder } from "@/lib/orders"
import { getServicePriceRub } from "@/lib/service-prices"
import {
  couponServiceDetailsFromPricing,
  resolveCouponPricingFromBody,
} from "@/lib/cabinet-coupon-apply"

const bodySchema = z.object({
  smartlinkId: z.string().trim().min(1),
  applyCoupon: z.boolean().optional(),
  couponCode: z.string().optional(),
})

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
    return NextResponse.json({ error: "Некорректный JSON" }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Укажите smartlinkId" }, { status: 400 })
  }

  const link = await getSmartlinkById(parsed.data.smartlinkId)
  if (!link || link.userId !== user.id) {
    return NextResponse.json({ error: "Смартлинк не найден" }, { status: 404 })
  }
  if (isReleaseBoundSmartlink(link)) {
    return NextResponse.json({ error: "Смартлинк этого релиза не требует оплаты" }, { status: 400 })
  }
  if (!link.coverPath?.trim()) {
    return NextResponse.json({ error: "Сначала загрузите обложку" }, { status: 400 })
  }


  const priceRub = await getServicePriceRub("tools_smartlink")
  const priced = await resolveCouponPricingFromBody({
    userId: user.id,
    orderType: "tools_smartlink",
    amountRub: priceRub,
    body: body as Record<string, unknown>,
  })
  if (isSmartlinkPubliclyActive(link)) priced.error = "Смартлинк уже активен"
  const checkout = await beginWalletCheckout(user.id, "tools_smartlink", body as Record<string, unknown>, priced)
  if ("response" in checkout) return checkout.response

  const order = await createOrder({
    orderType: "tools_smartlink",
    userId: user.id,
    totalAmount: priced.amountRub.toFixed(2),
    releaseId: link.id,
    serviceDetails: couponServiceDetailsFromPricing(priced),
  })

  return checkout.pay(order)
}
