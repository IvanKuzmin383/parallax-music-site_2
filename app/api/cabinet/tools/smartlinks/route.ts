import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import {
  coverUrlForSmartlink,
  createSmartlink,
  isReleaseBoundSmartlink,
  isToolsSmartlinkPublished,
  listSmartlinksByUserId,
} from "@/lib/cabinet-smartlinks"
import { canUseReleaseSmartlink, existingImportedSmartlink, resolveCabinetSmartlinkContext } from "@/lib/cabinet-smartlink"
import {
  getSmartlinkListStatsByKeys,
  smartlinkKeyForStandalone,
} from "@/lib/smartlink-analytics"
import { getServicePriceRub } from "@/lib/service-prices"
import { smartlinkPublicPath, smartlinkPublicUrl } from "@/lib/smartlink-public-origin"

const createSchema = z.object({
  title: z.string().trim().max(200).optional(),
  artistName: z.string().trim().max(200).optional(),
  fromReleaseId: z.string().trim().min(1).max(200).optional(),
}).strict()

export async function GET(request: NextRequest) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const user = await getCabinetUserByEmail(session.email)
  if (!user) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })

  const [items, priceRub] = await Promise.all([
    listSmartlinksByUserId(user.id),
    getServicePriceRub("tools_smartlink").catch(() => null),
  ])
  const statsMap = await getSmartlinkListStatsByKeys(
    items.map((link) => smartlinkKeyForStandalone(link.id)),
  )
  return NextResponse.json({
    priceRub,
    items: await Promise.all(items.map(async (link) => {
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
        isReleaseBound: isReleaseBoundSmartlink(link),
        isPublic: await isToolsSmartlinkPublished(link),
        coverUrl: coverUrlForSmartlink(link),
        updatedAt: link.updatedAt,
        views7d: stats?.views7d ?? 0,
        clicks7d: stats?.clicks7d ?? 0,
      }
    })),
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
    return NextResponse.json({ error: "Некорректный JSON" }, { status: 400 })
  }
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Некорректные данные" }, { status: 400 })
  }

  const fromId = parsed.data.fromReleaseId?.trim()
  if (fromId) {
    const ctx = await resolveCabinetSmartlinkContext(fromId, session.email)
    if (!ctx) return NextResponse.json({ error: "Релиз не найден" }, { status: 404 })

    if (!canUseReleaseSmartlink(ctx)) {
      return NextResponse.json({ error: "Смартлинк доступен с момента отправки релиза на модерацию" }, { status: 403 })
    }
    const importedId = await existingImportedSmartlink(ctx)
    const key = ctx.releaseId ?? ctx.track.albumId ?? ctx.track.id
    return NextResponse.json({
      editorPath: importedId
        ? `/cabinet/tools/smartlinks/${encodeURIComponent(importedId)}`
        : `/cabinet/distribution/music/${encodeURIComponent(key)}/smartlink`,
    })
  }

  const created = await createSmartlink({
    userId: user.id,
    title: parsed.data.title,
    artistName: parsed.data.artistName,
  })
  return NextResponse.json({ id: created.id, slug: created.slug }, { status: 201 })
}
