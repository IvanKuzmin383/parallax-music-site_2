import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { getServicePriceRub } from "@/lib/service-prices"
import { respondWithWalletPayment } from "@/lib/cabinet-wallet-pay"
import { createOrder } from "@/lib/orders"
import {
  couponServiceDetailsFromPricing,
  resolveCouponPricingFromBody,
} from "@/lib/cabinet-coupon-apply"
import { getCabinetReleaseDetail } from "@/lib/cabinet/release-detail"
import { getCatalogOrderContact } from "@/lib/cabinet/catalog-order-contact"
import { isDraftLikeStatus } from "@/lib/cabinet/adapters/map-track-to-release"

async function resolveOwnedCatalogItem(ownerEmail: string, catalogId: string) {
  const item = await getCabinetReleaseDetail(ownerEmail, catalogId, true)
  if (!item) return null
  if (item.release) {
    if (isDraftLikeStatus(item.release.status)) return null
    return {
      releaseId: item.release.id,
      trackTitle: item.release.title,
      artistName: item.release.artistName,
      source: "release" as const,
    }
  }

  // В старом каталоге карточка альбома может существовать только по album_id треков.
  const [track] = item.tracks
  if (!track) return null
  return {
    releaseId: catalogId,
    trackTitle: item.album?.title.trim() || track.trackName,
    artistName: item.album?.artistName.trim() || track.artistName || "",
    source: track.albumId ? "album" as const : "track" as const,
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

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Неверный формат запроса" }, { status: 400 })
  }

  const raw = body as Record<string, unknown>
  const releaseIdRaw = typeof raw.releaseId === "string" ? raw.releaseId.trim() : ""
  const comment = typeof raw.comment === "string" ? raw.comment.trim() : ""

  if (!releaseIdRaw) {
    return NextResponse.json(
      { error: "Выберите релиз из загруженных в кабинете" },
      { status: 400 }
    )
  }

  if (raw.contentConfirmed !== true) {
    return NextResponse.json(
      { error: "Подтвердите права на размещение и отсутствие ненормативной лексики" },
      { status: 400 }
    )
  }

  const owned = await resolveOwnedCatalogItem(user.email, releaseIdRaw)
  if (!owned) {
    return NextResponse.json(
      { error: "Релиз не найден или не принадлежит вашему аккаунту" },
      { status: 400 }
    )
  }

  const priceRub = await getServicePriceRub("business_music")
  const priced = await resolveCouponPricingFromBody({
    userId: user.id,
    orderType: "business_music",
    amountRub: priceRub,
    body: raw,
  })
  if (priced.error) {
    return NextResponse.json({ error: priced.error }, { status: 400 })
  }

  const { contactEmail, contactTelegram, contactType, contactValue } = getCatalogOrderContact(user)
  const displayTitle = owned.artistName
    ? `${owned.artistName} - ${owned.trackTitle}`
    : owned.trackTitle

  const order = await createOrder({
    orderType: "business_music",
    userId: user.id,
    tracksCount: 1,
    totalAmount: priced.amountRub.toFixed(2),
    contactEmail,
    contactTelegram,
    serviceDetails: {
      trackTitle: displayTitle,
      artistName: owned.artistName,
      releaseId: owned.releaseId,
      catalogSource: owned.source,
      contentConfirmed: true,
      comment,
      contactType,
      contactValue,
      ...couponServiceDetailsFromPricing(priced),
    },
  })

  return respondWithWalletPayment(order)
}
