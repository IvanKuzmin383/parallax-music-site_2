import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { beginWalletCheckout } from "@/lib/wallet-checkout"
import { createOrder } from "@/lib/orders"
import { getServicePriceRub } from "@/lib/service-prices"
import { TOOLS_SLOWED_REVERB_CREDITS_PER_PURCHASE } from "@/lib/tools-slowed-reverb-pricing"
import {
  couponServiceDetailsFromPricing,
  resolveCouponPricingFromBody,
} from "@/lib/cabinet-coupon-apply"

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

  let raw: Record<string, unknown> = {}
  try {
    const body = await request.json()
    if (body && typeof body === "object") raw = body as Record<string, unknown>
  } catch {
    /* optional body */
  }

  const priceRub = await getServicePriceRub("tools_slowed_reverb")
  const priced = await resolveCouponPricingFromBody({
    userId: user.id,
    orderType: "tools_slowed_reverb_download",
    amountRub: priceRub,
    body: raw,
  })
  const checkout = await beginWalletCheckout(user.id, "tools_slowed_reverb_download", raw, priced)
  if ("response" in checkout) return checkout.response

  const order = await createOrder({
    orderType: "tools_slowed_reverb_download",
    userId: user.id,
    tracksCount: TOOLS_SLOWED_REVERB_CREDITS_PER_PURCHASE,
    totalAmount: priced.amountRub.toFixed(2),
    serviceDetails: couponServiceDetailsFromPricing(priced),
  })

  return checkout.pay(order)
}