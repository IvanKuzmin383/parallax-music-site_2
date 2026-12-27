import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import {
  assertUploadDraftBundlePayment,
  uploadDraftRequiredPaymentRub,
} from "@/lib/cabinet-upload-draft-addons"
import { respondWithWalletPayment } from "@/lib/cabinet-wallet-pay"
import { acceptsCurrentOffer } from "@/lib/legal-acceptance"
import { checkKycVerifiedForDistribution } from "@/lib/cabinet-kyc-gate"
import { createOrder, getOrderById, updateOrderStatus } from "@/lib/orders"
import {
  getReleaseById,
  isReleaseEditableStatus,
  markReleaseAwaitingPayment,
  releasePayloadForPricing,
} from "@/lib/releases"
import { matchesReleaseBundle } from "@/lib/release-submit"
import { getTracksByReleaseId } from "@/lib/tracks"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const { id } = await params
  const release = await getReleaseById(id)
  if (!release || release.userId.toLowerCase() !== session.email.toLowerCase()) {
    return NextResponse.json({ error: "Релиз не найден" }, { status: 404 })
  }

  const user = await getCabinetUserByEmail(session.email)
  if (!user) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })

  const kycGate = checkKycVerifiedForDistribution(user)
  if (kycGate) return NextResponse.json(kycGate.body, { status: kycGate.status })
  const body = await request.json().catch(() => null)
  if (!isReleaseEditableStatus(release.status) || body?.expectedUpdatedAt !== release.updatedAt) {
    return NextResponse.json({ error: "Релиз изменился. Обновите страницу." }, { status: 409 })
  }
  if (!acceptsCurrentOffer(body?.consentOffer, body?.offerHash)) {
    return NextResponse.json({ error: "Подтвердите текущую редакцию оферты" }, { status: 409 })
  }
  const payload = releasePayloadForPricing(release)
  const totalRub = await uploadDraftRequiredPaymentRub(payload)
  if (totalRub !== body.expectedAmountRub || !Number.isFinite(totalRub)) {
    return NextResponse.json({ error: "Стоимость изменилась. Проверьте сумму заново." }, { status: 409 })
  }
  if (totalRub <= 0) {
    return NextResponse.json({ ok: true, skippedPayment: true })
  }

  // Идемпотентность: повторный клик "Оплатить" не должен создавать второй заказ.
  const alreadyPaid = await assertUploadDraftBundlePayment(payload, release.bundleOrderId)
  if (alreadyPaid.ok && release.bundleOrderId) {
    const existing = await getOrderById(release.bundleOrderId)
    if (existing?.orderType !== "upload_addon_bundle" || existing.userId !== user.id ||
        existing.releaseId !== id || !matchesReleaseBundle(payload, existing.uploadAddonBundlePayloadJson ?? null)) {
      return NextResponse.json({ error: "Состав заказа изменился. Уточните оплату в поддержке." }, { status: 409 })
    }
    return NextResponse.json({
      paid: true,
      orderId: release.bundleOrderId,
      paymentId: existing?.paymentId ?? `wallet:existing:${release.bundleOrderId}`,
      walletBalance: user.walletBalance ?? 0,
    })
  }

  if (release.bundleOrderId) {
    const existing = await getOrderById(release.bundleOrderId)
    if (existing?.status !== "failed") {
      return NextResponse.json({
        error: "У релиза уже есть заказ. Проверьте его статус в поддержке до повторной оплаты.",
      }, { status: 409 })
    }
  }

  const tracks = await getTracksByReleaseId(id)
  const order = await createOrder({
    orderType: "upload_addon_bundle",
    userId: user.id,
    tracksCount: tracks.length,
    totalAmount: totalRub.toFixed(2),
    releaseId: id,
    uploadAddonBundlePayloadJson: JSON.stringify(payload),
  })

  if (!await markReleaseAwaitingPayment(release, order.id)) {
    await updateOrderStatus(order.id, "failed")
    return NextResponse.json({ error: "Изменились данные релиза или заказа. Обновите страницу." }, { status: 409 })
  }

  return respondWithWalletPayment(order)
}
