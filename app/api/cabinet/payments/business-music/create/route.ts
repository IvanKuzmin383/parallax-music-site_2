import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { getServicePriceRub } from "@/lib/service-prices"
import { beginWalletCheckout } from "@/lib/wallet-checkout"
import { createOrder } from "@/lib/orders"
import {
  couponServiceDetailsFromPricing,
  resolveCouponPricingFromBody,
} from "@/lib/cabinet-coupon-apply"
import { getCabinetReleaseDetail } from "@/lib/cabinet/release-detail"
import { getCatalogOrderContact } from "@/lib/cabinet/catalog-order-contact"
import { isDraftLikeStatus } from "@/lib/cabinet/adapters/map-track-to-release"

async function resolveOwnedCatalogItem(ownerEmail: string, catalogId: string, trackId: string) {
  const item = await getCabinetReleaseDetail(ownerEmail, catalogId, true)
  if (!item) return null
  if (item.release && isDraftLikeStatus(item.release.status)) return null
  // В старом каталоге карточка альбома может существовать только по album_id треков.
  const album = item.release ? item.release.kind === "album" : Boolean(item.tracks[0]?.albumId)
  if (album) {
    const track = item.tracks.find(t => t.id === trackId)
    if (!track) return null
    return {
      releaseId: catalogId,
      trackId: track.id,
      trackTitle: track.trackName,
      artistName: track.artistName || item.release?.artistName || item.album?.artistName || "",
      source: item.release ? "release" : "album",
    }
  }
  if (trackId || item.tracks.length > 1) return null
  if (item.release) {
    return {
      releaseId: item.release.id,
      trackId: item.tracks[0]?.id,
      trackTitle: item.release.title,
      artistName: item.release.artistName,
      source: "release" as const,
    }
  }

  const [track] = item.tracks
  if (!track) return null
  return {
    releaseId: catalogId,
    trackId: track.id,
    trackTitle: track.trackName,
    artistName: track.artistName || "",
    source: "track" as const,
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
  const trackId = typeof raw.trackId === "string" ? raw.trackId.trim() : ""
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

  const owned = await resolveOwnedCatalogItem(user.email, releaseIdRaw, trackId)
  if (!owned) {
    return NextResponse.json(
      { error: "Проверьте выбранный релиз и трек из вашего кабинета" },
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
  const checkout = await beginWalletCheckout(user.id, "business_music", raw, priced)
  if ("response" in checkout) return checkout.response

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
      trackId: owned.trackId,
      catalogSource: owned.source,
      contentConfirmed: true,
      comment,
      contactType,
      contactValue,
      ...couponServiceDetailsFromPricing(priced),
    },
  })

  return checkout.pay(order)
}
