import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import {
  coverUrlForSmartlink,
  createSmartlink,
  isSmartlinkPubliclyActive,
  listSmartlinksByUserId,
  updateSmartlink,
} from "@/lib/cabinet-smartlinks"
import { resolveCabinetSmartlinkContext } from "@/lib/cabinet-smartlink"
import { ensureSmartlinkPreviewAudio, previewErrorMessage, PreviewError } from "@/lib/smartlink-preview-audio"
import {
  getSmartlinkListStatsByKeys,
  smartlinkKeyForStandalone,
} from "@/lib/smartlink-analytics"
import { getServicePriceRub } from "@/lib/service-prices"
import { smartlinkPublicPath, smartlinkPublicUrl } from "@/lib/smartlink-public-origin"

const createSchema = z.object({
  title: z.string().trim().max(200).optional(),
  artistName: z.string().trim().max(200).optional(),
  /** Импорт из релиза / трека кабинета */
  fromReleaseId: z.string().trim().optional(),
})

export async function GET(request: NextRequest) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const user = await getCabinetUserByEmail(session.email)
  if (!user) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })

  const [items, priceRub] = await Promise.all([
    listSmartlinksByUserId(user.id),
    getServicePriceRub("tools_smartlink"),
  ])
  const statsMap = await getSmartlinkListStatsByKeys(
    items.map((link) => smartlinkKeyForStandalone(link.id)),
  )
  return NextResponse.json({
    priceRub,
    items: items.map((link) => {
      const stats = statsMap.get(smartlinkKeyForStandalone(link.id))
      return {
        id: link.id,
        slug: link.slug,
        title: link.title,
        artistName: link.artistName,
        status: link.status,
        mode: link.mode,
        paidUntil: link.paidUntil,
        publicPath: smartlinkPublicPath(link.slug),
        publicUrl: smartlinkPublicUrl(link.slug),
        isPublic: isSmartlinkPubliclyActive(link),
        coverUrl: coverUrlForSmartlink(link),
        updatedAt: link.updatedAt,
        views7d: stats?.views7d ?? 0,
        clicks7d: stats?.clicks7d ?? 0,
      }
    }),
  })
}

export async function POST(request: NextRequest) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const user = await getCabinetUserByEmail(session.email)
  if (!user) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    body = {}
  }
  const parsed = createSchema.safeParse(body ?? {})
  if (!parsed.success) {
    return NextResponse.json({ error: "Некорректные данные" }, { status: 400 })
  }

  const fromId = parsed.data.fromReleaseId?.trim()
  if (fromId) {
    const ctx = await resolveCabinetSmartlinkContext(fromId, session.email)
    if (!ctx) return NextResponse.json({ error: "Релиз не найден" }, { status: 404 })

    // cover: physical path from track/release
    const coverPath = ctx.track.coverPath?.trim() || null
    let previewAudioPath: string | null = null
    try {
      previewAudioPath = await ensureSmartlinkPreviewAudio({
        trackId: "tr-" + ctx.track.id,
        sourceWavPath: ctx.track.audioPath,
        startSec: ctx.theme.previewAudioStartSec,
      })
    } catch (error) {
      if (ctx.theme.previewAudioEnabled) {
        return NextResponse.json({ error: previewErrorMessage(error) }, { status: error instanceof PreviewError ? 400 : 503 })
      }
    }
    const created = await createSmartlink({
      userId: user.id,
      title: ctx.title,
      artistName: ctx.artist,
      mode: "promo",
      releaseId: ctx.releaseId,
      trackId: ctx.track.id,
      coverPath,
      previewAudioPath,
      platformLinks: ctx.platformLinks,
      theme: ctx.theme,
    })
    // Для артистов дистрибуции промо из релиза - без отдельной оплаты
    await updateSmartlink(created.id, { status: "active", paidUntil: null })
    return NextResponse.json({ id: created.id, slug: created.slug }, { status: 201 })
  }

  const created = await createSmartlink({
    userId: user.id,
    title: parsed.data.title,
    artistName: parsed.data.artistName,
    mode: "standalone",
  })
  return NextResponse.json({ id: created.id, slug: created.slug }, { status: 201 })
}
