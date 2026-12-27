import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { getLegacyDraftPricing, legacyDateError, reserveLegacyDraftPayment } from "@/lib/legacy-draft-pricing"
import { checkLegacyDraftArtists } from "@/lib/legacy-track-submission"
import { respondWithWalletPayment } from "@/lib/cabinet-wallet-pay"
import { createOrder, updateOrderStatus } from "@/lib/orders"
import { getUploadDraftById } from "@/lib/upload-drafts"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  const { id } = await params
  const draft = await getUploadDraftById(id)
  if (!draft || draft.userId.toLowerCase() !== session.email.toLowerCase()) {
    return NextResponse.json({ error: "Черновик не найден" }, { status: 404 })
  }
  const user = await getCabinetUserByEmail(session.email)
  if (!user) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })

  const pricing = await getLegacyDraftPricing(draft, user.id)
  if (!pricing.ok) return NextResponse.json({ error: pricing.error }, { status: pricing.status })
  const { paid, quote } = pricing
  if (paid) {
    return NextResponse.json({
      paid: true, orderId: paid.id, paymentId: paid.payment_id ?? `wallet:existing:${paid.id}`,
      walletBalance: user.walletBalance ?? 0,
    })
  }
  if (pricing.source || pricing.album) {
    const error = legacyDateError(pricing.releaseDate, quote.dateRetained)
    if (error) return NextResponse.json({ error }, { status: 400 })
  }
  if (user.subscriptionName || quote.amountRub > 0) {
    const blocked = await checkLegacyDraftArtists(user, draft, pricing.source, pricing.album?.tracks)
    if (blocked) return NextResponse.json(blocked, { status: blocked.status })
  }
  const conflict = () => NextResponse.json({ error: "Черновик или заказ изменился. Обновите страницу." }, { status: 409 })
  if (quote.amountRub === 0) {
    if (!await reserveLegacyDraftPayment(draft, null)) return conflict()
    return NextResponse.json({ ok: true, skippedPayment: true })
  }

  const order = await createOrder({
    orderType: "upload_addon_bundle",
    userId: user.id,
    tracksCount: 1,
    totalAmount: quote.amountRub.toFixed(2),
    draftId: draft.id,
    uploadAddonBundlePayloadJson: JSON.stringify({
      ...draft.payload, addons: draft.payload.addons ?? {}, releaseDate: pricing.releaseDate,
      releaseCharge: { dateRub: quote.dateRub, amountRub: quote.amountRub },
    }),
  })
  if (!await reserveLegacyDraftPayment(draft, order.id)) {
    await updateOrderStatus(order.id, "failed")
    return conflict()
  }

  return respondWithWalletPayment(order)
}
