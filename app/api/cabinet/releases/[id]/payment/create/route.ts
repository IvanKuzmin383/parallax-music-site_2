import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { clientExecute, withTransaction } from "@/lib/database"
import { assertFixPackCreditsForTracks } from "@/lib/fix-pack-credits"
import { checkUploadArtistSlots } from "@/lib/cabinet-upload-artist-policy"
import { checkSubscriptionTrackLimit } from "@/lib/subscription-track-limit-server"
import { parseLocalDateFromYyyyMmDd, RELEASE_DATE_OCCUPIED_MESSAGE } from "@/lib/release-date-validation"
import { releaseDateError } from "@/lib/release-pricing"
import { getReleasePricing, releasePaymentPayload } from "@/lib/release-pricing-server"
import { getServicePriceRubMap } from "@/lib/service-prices"
import { respondWithWalletPayment } from "@/lib/cabinet-wallet-pay"
import { acceptsCurrentOffer } from "@/lib/legal-acceptance"
import { checkKycVerifiedForDistribution } from "@/lib/cabinet-kyc-gate"
import { createUploadAddonOrder } from "@/lib/orders"
import { findUserReleaseOccupyingDate, getReleaseById, isReleaseEditableStatus } from "@/lib/releases"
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

  const prices = await getServicePriceRubMap()
  const result = await withTransaction(async client => {
    const owner = await getCabinetUserByEmail(session.email, { lockIn: client })
    const saved = await getReleaseById(id, client)
    if (!owner || owner.id !== user.id || !saved || saved.userId !== release.userId ||
        saved.updatedAt !== body.expectedUpdatedAt || !isReleaseEditableStatus(saved.status)) {
      return { ok: false, error: "Релиз изменился. Обновите страницу.", status: 409 } as const
    }
    const pricing = await getReleasePricing(saved, owner.id, client, prices)
    if (!pricing.ok) return pricing
    const { amountRub, dateRetained } = pricing.quote
    if (amountRub === 0) {
      const paid = saved.bundleOrderId && pricing.snapshot.orderIds.includes(saved.bundleOrderId)
      return { ok: true, order: null, paid: Boolean(paid), orderId: paid ? saved.bundleOrderId : undefined,
        walletBalance: owner.walletBalance ?? 0 } as const
    }
    if (amountRub !== body.expectedAmountRub) {
      return { ok: false, error: "Стоимость изменилась. Проверьте сумму заново.", status: 409 } as const
    }
    const today = parseLocalDateFromYyyyMmDd(pricing.context.today)!
    const dateError = releaseDateError(saved.releaseDate, today, dateRetained, Boolean(saved.acceptShortReleaseDate))
    if (dateError) return { ok: false, error: dateError, status: 400 } as const
    if (await findUserReleaseOccupyingDate(saved.userId, saved.releaseDate!, id, saved.artistName, client)) {
      return { ok: false, error: RELEASE_DATE_OCCUPIED_MESSAGE, status: 409 } as const
    }
    const tracks = await getTracksByReleaseId(id, client)
    const policyError = await checkUploadArtistSlots(owner, saved.artistName, client)
    if (policyError) return { ok: false, error: policyError, status: 403 } as const
    const limitError = await checkSubscriptionTrackLimit(owner, {
      artistName: saved.artistName, tracksToAdd: tracks.length, excludeTrackIds: tracks.map(track => track.id),
    }, client)
    if (limitError) return limitError
    const credits = assertFixPackCreditsForTracks(owner, tracks)
    if (!credits.ok) return { ok: false, error: credits.error, status: 403 } as const

    // Сохраняем предыдущие платежи и резервируем один новый заказ до списания.
    const order = await createUploadAddonOrder({
      orderType: "upload_addon_bundle",
      userId: owner.id,
      tracksCount: tracks.length,
      totalAmount: amountRub.toFixed(2),
      releaseId: id,
      uploadAddonBundlePayloadJson: JSON.stringify(releasePaymentPayload(saved, pricing.quote)),
    }, client)
    const changed = await clientExecute(client,
      `UPDATE releases SET bundle_order_id = ?, pricing_snapshot = ?::jsonb,
       status = CASE WHEN status = 'draft' THEN 'awaiting_payment' ELSE status END WHERE id = ?`,
      [order.id, JSON.stringify(pricing.snapshot), id])
    if (changed !== 1) throw new Error("Не удалось привязать заказ к релизу")
    return { ok: true, order } as const
  })
  if (!result.ok) return NextResponse.json("code" in result ? result : { error: result.error }, { status: result.status })
  if (!result.order) {
    return NextResponse.json({
      ok: true, skippedPayment: true, paid: result.paid, orderId: result.orderId, walletBalance: result.walletBalance,
    })
  }
  return respondWithWalletPayment(result.order)
}
