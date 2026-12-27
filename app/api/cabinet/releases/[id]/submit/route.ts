import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { checkKycVerifiedForDistribution } from "@/lib/cabinet-kyc-gate"
import { getReleasePricing } from "@/lib/release-pricing-server"
import { getReleaseById } from "@/lib/releases"
import { submitReleaseToModeration } from "@/lib/release-submit"
import { currentOffer, getClientIp, getUserAgent } from "@/lib/legal-acceptance"

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = getCabinetSession(getCabinetToken(request))
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  const release = await getReleaseById((await params).id)
  const user = await getCabinetUserByEmail(session.email)
  if (!release || !user || release.userId.toLowerCase() !== session.email.toLowerCase()) {
    return NextResponse.json({ error: "Релиз не найден" }, { status: 404 })
  }
  const pricing = await getReleasePricing(release, user.id)
  if (!pricing.ok) return NextResponse.json({ error: pricing.error }, { status: pricing.status })
  return NextResponse.json({ ...currentOffer(), pricing: pricing.context }, { headers: { "Cache-Control": "private, no-store" } })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const user = await getCabinetUserByEmail(session.email)
  if (!user) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })
  const kycGate = checkKycVerifiedForDistribution(user)
  if (kycGate) return NextResponse.json(kycGate.body, { status: kycGate.status })

  const { id } = await params
  const release = await getReleaseById(id)
  if (!release || release.userId.toLowerCase() !== session.email.toLowerCase()) {
    return NextResponse.json({ error: "Релиз не найден" }, { status: 404 })
  }

  const body = await request.json().catch(() => null)
  const preparePayment = body?.action === "prepare_payment"
  const result = await submitReleaseToModeration(id, {
    consentOffer: body?.consentOffer === true,
    offerHash: body?.offerHash,
    expectedAmountRub: body?.expectedAmountRub,
    expectedUpdatedAt: body?.expectedUpdatedAt,
    clientIp: getClientIp(request),
    userAgent: getUserAgent(request),
  }, preparePayment ? { preparePayment: true } : undefined)

  if (!result.ok) {
    return NextResponse.json("code" in result ? result : { error: result.error }, { status: result.status })
  }
  if (preparePayment) {
    const amountRub = result.amountRub ?? 0
    return NextResponse.json({ requiresPayment: amountRub > 0, amountRub })
  }
  return NextResponse.json({ release: result.release, tracks: result.tracks })
}
