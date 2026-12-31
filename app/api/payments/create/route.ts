import { NextRequest, NextResponse } from "next/server"
import {
  type PlanId,
  isPlanId,
  calculateTotalAmount,
  planIdToSubscriptionName,
  getMaxPeriods,
  normalizePeriodsCount,
} from "@/lib/plan-pricing"
import { createOrder } from "@/lib/orders"
import { recordStageVisit } from "@/lib/stage-conversion-visit"
import { assertTbankConfigured } from "@/lib/tbank-cabinet-payment"
import { createTbankSubscriptionPayment } from "@/lib/tbank-subscription"
import { getCabinetSession, getCabinetToken } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { getPrimaryArtistSlot, listCabinetArtistSubscriptionsByUserId } from "@/lib/cabinet-artist-subscriptions"
import { isArtistSubscriptionSlotActive } from "@/lib/cabinet-upload-subscription-client"
import { getSubscriptionPlanPurchaseBlockReason } from "@/lib/subscription-plan-eligibility"
import { getTracksByUserId } from "@/lib/tracks"

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type Period = "month" | "year"
type PurchaseIntent = "extra_slot"

type ValidInput = {
  planId: PlanId
  period: Period
  periodsCount: number
  enableRecurrent: boolean
  purchaseIntent?: PurchaseIntent
  slotId?: string
}

function parsePurchaseIntent(raw: unknown): PurchaseIntent | undefined {
  return raw === "extra_slot" ? "extra_slot" : undefined
}

function validateInput(body: unknown): ValidInput | { error: string; code: string } {
  if (!body || typeof body !== "object") {
    return { error: "Invalid body", code: "invalid_body" }
  }

  const b = body as Record<string, unknown>
  const planIdRaw = b.planId
  const periodRaw = b.period
  const periodsCountRaw = b.periodsCount
  const purchaseIntent = parsePurchaseIntent(b.purchaseIntent)
  const slotId = typeof b.slotId === "string" ? b.slotId.trim() : undefined
  if (b.slotId !== undefined && (!slotId || purchaseIntent === "extra_slot")) {
    return { error: "Проверьте выбранный слот", code: "invalid_slot" }
  }

  if (
    b.consentPublicOffer !== true ||
    b.consentTermsOfUse !== true ||
    b.consentPersonalData !== true ||
    b.consentPrivacyPolicy !== true
  ) {
    return {
      error:
        "Необходимо подтвердить согласие с публичной офертой и лицензионными условиями, условиями использования, обработкой персональных данных и политикой конфиденциальности",
      code: "consent_required",
    }
  }

  if (typeof planIdRaw !== "string" || !isPlanId(planIdRaw)) {
    return { error: "Invalid plan", code: "invalid_plan" }
  }

  if (purchaseIntent === "extra_slot" && planIdRaw === "label") {
    return {
      error: "Для неограниченного числа артистов оформите тариф Label, а не доп. слот",
      code: "invalid_intent",
    }
  }

  const period = periodRaw === "month" || periodRaw === "year" ? periodRaw : null
  if (!period) {
    return { error: "Invalid period", code: "invalid_period" }
  }

  const periodsCount =
    typeof periodsCountRaw === "number" && Number.isInteger(periodsCountRaw) ? periodsCountRaw : NaN
  const maxPeriods = getMaxPeriods(period)
  if (!Number.isFinite(periodsCount) || normalizePeriodsCount(period, periodsCount) !== periodsCount) {
    return { error: `Periods count must be 1-${maxPeriods}`, code: "invalid_periods" }
  }

  return {
    planId: planIdRaw,
    period,
    periodsCount,
    enableRecurrent: purchaseIntent !== "extra_slot" && b.enableRecurrent === true,
    purchaseIntent,
    slotId,
  }
}

export async function POST(request: NextRequest) {
  const session = getCabinetSession(getCabinetToken(request))
  const user = session && await getCabinetUserByEmail(session.email)
  if (!user) {
    return NextResponse.json(
      { error: "Войдите в кабинет для оплаты", code: "auth_required" },
      { status: 401 }
    )
  }
  const userId = user.id
  const email = user.email.trim().toLowerCase()
  if (!EMAIL_REGEX.test(email)) {
    return NextResponse.json({ error: "Проверьте email кабинета", code: "invalid_email" }, { status: 400 })
  }

  const tbankCfg = assertTbankConfigured()
  if (!tbankCfg.ok) {
    console.error("[payments/create] Missing TBANK env")
    return NextResponse.json(
      { error: "Payment configuration error", code: "config_error" },
      { status: 500 }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON", code: "invalid_body" }, { status: 400 })
  }

  const validated = validateInput(body)
  if ("error" in validated) {
    return NextResponse.json({ error: validated.error, code: validated.code }, { status: 400 })
  }

  const { planId, period, periodsCount, purchaseIntent, slotId } = validated
  const slots = await listCabinetArtistSubscriptionsByUserId(userId)
  const primary = getPrimaryArtistSlot(user, slots)
  if ((user.primaryArtistSlotId || slots.length) && !primary) {
    return NextResponse.json(
      { error: "Уточните основной слот в поддержке перед оплатой", code: "slot_review" }, { status: 409 }
    )
  }
  const slot = slotId ? slots.find(s => s.id === slotId) : slots.length === 1 ? primary : undefined
  const additional = purchaseIntent === "extra_slot" || slot?.id !== primary?.id
  const enableRecurrent = !additional && validated.enableRecurrent
  if (purchaseIntent === "extra_slot") {
    const activeSlots = slots.filter(s => isArtistSubscriptionSlotActive(s.subscriptionExpiresAt))
    if (activeSlots.some((s) => s.subscriptionName === "Label")) {
      return NextResponse.json(
        { error: "На тарифе Label дополнительные слоты не нужны", code: "label_unlimited" },
        { status: 400 }
      )
    }
    if (activeSlots.length === 0) {
      return NextResponse.json(
        {
          error: "Сначала оформите основную подписку, затем можно купить доп. слот артиста",
          code: "no_base_subscription",
        },
        { status: 400 }
      )
    }
  } else {
    if (slotId && !slot) {
      return NextResponse.json({ error: "Слот недоступен", code: "invalid_slot" }, { status: 400 })
    }
    if (slots.length > 1 && !slot) {
      return NextResponse.json({ error: "Выберите слот артиста", code: "slot_required" }, { status: 400 })
    }
    if (additional && planId === "label") {
      return NextResponse.json({ error: "Для Label выберите основной слот", code: "invalid_slot" }, { status: 400 })
    }
    const tracks = await getTracksByUserId(user.email)
    const block = getSubscriptionPlanPurchaseBlockReason(planId, tracks, slots.length > 1 ? slot : undefined)
    if (block) {
      return NextResponse.json({ error: block, code: "plan_eligibility" }, { status: 403 })
    }
  }

  const totalAmountNumber = calculateTotalAmount(planId, period, periodsCount)
  if (!Number.isFinite(totalAmountNumber) || totalAmountNumber <= 0) {
    console.error("[payments/create] Invalid total amount", { planId, period, periodsCount, totalAmountNumber })
    return NextResponse.json({ error: "Invalid plan configuration", code: "invalid_plan" }, { status: 400 })
  }
  const totalAmount = totalAmountNumber.toFixed(2)

  const order = await createOrder({
    orderType: "subscription",
    autopayRequested: enableRecurrent,
    userEmail: email,
    planId,
    period,
    periodsCount,
    totalAmount,
    userId,
    serviceDetails: purchaseIntent === "extra_slot"
      ? { subscriptionPurchaseIntent: "extra_slot", primarySlotId: primary?.id }
      : slot ? { slotId: slot.id, primarySlotId: primary?.id } : undefined,
  })

  if (!additional) await recordStageVisit(request, order.id)
  const subscriptionName = planIdToSubscriptionName(planId)
  const periodLabel = period === "month" ? "мес" : "год"
  const description =
    purchaseIntent === "extra_slot"
      ? `Доп. слот артиста ${subscriptionName}, ${periodLabel} x ${periodsCount}, email ${email}`
      : `Подписка ${subscriptionName}, ${periodLabel} x ${periodsCount}, email ${email}`

  const pay = await createTbankSubscriptionPayment({
    orderId: order.id,
    totalAmount,
    description,
    customerEmail: email,
    planId,
    period,
    periodsCount,
    enableRecurrent,
    logPrefix: "payments/create",
  })

  if (!pay.ok) {
    return NextResponse.json(
      { error: pay.error, code: "payment_create_failed" },
      { status: 500 }
    )
  }

  return NextResponse.json({
    confirmationUrl: pay.confirmationUrl,
    paymentId: pay.paymentId,
    orderId: order.id,
  })
}
