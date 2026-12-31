import { NextRequest, NextResponse } from "next/server"
import { getOrderById, updateOrderStatus } from "@/lib/orders"
import { getTbankConfig, verifyTbankNotification } from "@/lib/tbank-acquiring"
import {
  bankAmount, bankId, claimTbankCredits, hasPriorRefundNotice, matchTbankPayment,
  needsCreditClaim, registerPaymentReview,
} from "@/lib/tbank-webhook"
import { recordPaymentSignal } from "@/lib/monitoring/payment-signal"
import { stageConversionsEnabled } from "@/lib/stage-conversions"
import { execute } from "@/lib/database"
import { fulfillFixPackOrder } from "@/lib/fulfill-fix-pack-order"
import { fulfillPaidOrder } from "@/lib/fulfill-paid-order"
import { fulfillSubscriptionOrder } from "@/lib/fulfill-subscription-order"
import {
  findTbankRecurrentTestByOrderId,
  saveTbankRecurrentTestRebillId,
  TBANK_RECURRENT_TEST_AMOUNT_KOPECKS,
  updateTbankRecurrentTestStatus,
} from "@/lib/tbank-recurrent-test-store"
import {
  findTbankReceiptTestByOrderId,
  TBANK_RECEIPT_TEST_AMOUNT_KOPECKS,
  updateTbankReceiptTestPaymentStatus,
  updateTbankReceiptTestRefundStatus,
} from "@/lib/tbank-receipt-test-store"

function getClientIp(request: NextRequest): string | null {
  const forwarded = request.headers.get("x-forwarded-for")
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || null
  }
  return request.headers.get("x-real-ip")
}

function isIpAllowed(ip: string | null): boolean {
  const whitelist = process.env.TBANK_WEBHOOK_IP_WHITELIST
  if (!whitelist?.trim()) return true
  if (!ip) return false
  const allowed = whitelist
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
  return allowed.includes(ip)
}

const failedStatuses = new Set(["REJECTED", "CANCELED", "REVERSED", "DEADLINE_EXPIRED"])

export async function POST(request: NextRequest) {
  const config = getTbankConfig()
  if (!config) {
    console.error("[payments/tbank/webhook] Missing TBANK env")
    return NextResponse.json({ error: "Payment configuration unavailable" }, { status: 503 })
  }

  const clientIp = getClientIp(request)
  if (!isIpAllowed(clientIp)) {
    console.error("[payments/tbank/webhook] Forbidden IP", clientIp)
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid notification" }, { status: 400 })
  }
  if (body.TerminalKey !== config.terminalKey || !verifyTbankNotification(body, config.password)) {
    return NextResponse.json({ error: "Invalid token" }, { status: 403 })
  }

  const status = typeof body.Status === "string" ? body.Status : ""
  const orderId = bankId(body.OrderId)
  const paymentId = bankId(body.PaymentId)
  const amountKopecks = bankAmount(body.Amount)
  const refund = status === "REFUNDED" || status === "PARTIAL_REFUNDED"
  const reversal = status === "CANCELED" || status === "REVERSED"
  if (!status || !orderId || !paymentId || amountKopecks === null) {
    return NextResponse.json({ error: "Invalid payment details" }, { status: 400 })
  }
  if ((status === "CONFIRMED" || refund) &&
      ((body.Success !== true && body.Success !== "true") ||
       (body.ErrorCode !== undefined && body.ErrorCode !== 0 && body.ErrorCode !== "0"))) {
    return NextResponse.json({ error: "Inconsistent status" }, { status: 400 })
  }

  const receiptTest = await findTbankReceiptTestByOrderId(orderId)
  if (receiptTest) {
    if (paymentId !== receiptTest.paymentId || (status === "CONFIRMED" && amountKopecks !== TBANK_RECEIPT_TEST_AMOUNT_KOPECKS)) {
      return NextResponse.json({ error: "Test payment mismatch" }, { status: 400 })
    }
    await updateTbankReceiptTestPaymentStatus(status)
    if (refund || reversal) await updateTbankReceiptTestRefundStatus(status)
    return new NextResponse("OK", { status: 200 })
  }

  const recurrentMatch = await findTbankRecurrentTestByOrderId(orderId)
  if (recurrentMatch) {
    const expected = recurrentMatch.step === "parent"
      ? recurrentMatch.state.parentPaymentId : recurrentMatch.state.childPaymentId
    if (paymentId !== expected || (status === "CONFIRMED" && amountKopecks !== TBANK_RECURRENT_TEST_AMOUNT_KOPECKS)) {
      return NextResponse.json({ error: "Test payment mismatch" }, { status: 400 })
    }
    const rebillId = bankId(body.RebillId)
    if (rebillId) await saveTbankRecurrentTestRebillId(rebillId)
    await updateTbankRecurrentTestStatus(orderId, status)
    return new NextResponse("OK", { status: 200 })
  }

  if (status !== "CONFIRMED" && !refund && !failedStatuses.has(status)) return new NextResponse("OK")
  // Вложенные DATA не входят в подпись. Реквизиты заказа и услуги берём из БД.
  const operationRef = refund
    ? bankId(body.RefundId) || bankId(body.OperationId) || bankId(body.ExternalOperationId)
    : ""
  const event = { orderId, paymentId, status, amountKopecks, operationRef }
  const order = await getOrderById(orderId)
  if (!order) {
    if (status !== "CONFIRMED" && !refund) return new NextResponse("OK")
    await registerPaymentReview(event, "unknown_order")
    return NextResponse.json({ error: "Order unavailable" }, { status: 503 })
  }
  const mismatch = await matchTbankPayment(order, event, refund)
  if (mismatch) {
    await registerPaymentReview(event, mismatch)
    if (status === "CONFIRMED" && mismatch === "amount_mismatch" && order.status !== "paid") {
      await recordPaymentSignal(order.id, "failed")
    }
    return NextResponse.json({ error: "Payment mismatch" }, { status: mismatch === "unbound_payment" ? 503 : 400 })
  }
  if (failedStatuses.has(status) && order.status === "pending") {
    await recordPaymentSignal(order.id, "failed")
    if (order.orderType === "fix_pack" || order.orderType === "subscription" || order.orderType === "wallet_topup") {
      await updateOrderStatus(order.id, "failed")
    }
  }

  if (status !== "CONFIRMED") {
    if (refund || (reversal && order.status === "paid")) {
      await registerPaymentReview(event, refund ? "refund" : "reversal")
    }
    if (stageConversionsEnabled && (refund || reversal)) {
      await execute(
        `INSERT INTO stage_conversion_refunds (order_id, payment_id)
         SELECT id, payment_id FROM orders WHERE id = ? AND payment_id = ? AND order_type IN ('subscription', 'fix_pack')
         ON CONFLICT DO NOTHING`,
        [orderId, paymentId]
      )
    }
    return new NextResponse("OK", { status: 200 })
  }

  if (order.status === "paid") {
    return new NextResponse("OK", { status: 200 })
  }
  if (await hasPriorRefundNotice(orderId, paymentId)) {
    await registerPaymentReview(event, "confirmation_after_refund")
    return NextResponse.json({ error: "Payment requires review" }, { status: 409 })
  }

  // Зафиксировать подтверждение до выдачи, в том числе если выдача затем прервётся.
  await recordPaymentSignal(order.id, "confirmed")
  const paidAt = new Date().toISOString()
  const amountRub = (amountKopecks / 100).toFixed(2)
  const tbankRebillId = bankId(body.RebillId) || null

  if (order.orderType === "subscription") {
    await fulfillSubscriptionOrder({
      order,
      paymentId,
      paidAt,
      amountRub,
      tbankRebillId,
      provider: "tbank",
    })
    return new NextResponse("OK", { status: 200 })
  }

  if (order.orderType === "fix_pack") {
    await fulfillFixPackOrder({
      order,
      paymentId,
      paidAt,
      amountRub,
      provider: "tbank",
    })
    return new NextResponse("OK", { status: 200 })
  }

  const claimCredits = needsCreditClaim(order)
  if (claimCredits && !await claimTbankCredits(order, paymentId)) {
    const current = await getOrderById(orderId)
    if (current?.status === "paid" && current.paymentId === paymentId) return new NextResponse("OK")
    return NextResponse.json({ error: "Payment processing" }, { status: 503 })
  }
  try {
    await fulfillPaidOrder({ order, paymentId, paidAt, amountRub, provider: "tbank" })
  } catch (error) {
    if (claimCredits) await registerPaymentReview(event, "credit_delivery_interrupted")
    throw error
  }

  return new NextResponse("OK", { status: 200 })
}
