import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { cabinetProfileCompleteForUpload } from "@/lib/cabinet-upload-profile-gate"
import { getPrimaryArtistSlot, listCabinetArtistSubscriptionsByUserId } from "@/lib/cabinet-artist-subscriptions"
import { getServerUploadSubscriptionBlockReason } from "@/lib/cabinet-upload-subscription-gate"

export async function GET(request: NextRequest) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  }

  try {
    const user = await getCabinetUserByEmail(session.email)
    if (!user) {
      return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })
    }

    const artistSubscriptions = await listCabinetArtistSubscriptionsByUserId(user.id)
    const primary = getPrimaryArtistSlot(user, artistSubscriptions)
    const uploadBlockReason = await getServerUploadSubscriptionBlockReason(user)

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        createdAt: user.createdAt,
        artistName: user.artistName,
        displayName: user.artistName || undefined,
        subscriptionName: user.subscriptionName,
        subscriptionExpiresAt: primary ? primary.subscriptionExpiresAt : user.subscriptionExpiresAt,
        primaryArtistSlotId: primary?.id,
        subscriptionTrackLimit: user.subscriptionTrackLimit,
        purchasedTracksBalance: user.purchasedTracksBalance ?? 0,
        streamingBalance: user.streamingBalance || 0,
        walletBalance: user.walletBalance || 0,
        profileCompleteForUpload: cabinetProfileCompleteForUpload(user),
        kycStatus: user.kycStatus ?? "unverified",
        kycRejectionReason: user.kycRejectionReason ?? null,
        artistSubscriptions,
        canUploadRelease: uploadBlockReason == null,
        uploadBlockReason,
      },
    })
  } catch (error) {
    console.error("Error fetching cabinet user:", error)
    return NextResponse.json(
      { error: "Не удалось загрузить информацию о пользователе" },
      { status: 500 }
    )
  }
}
