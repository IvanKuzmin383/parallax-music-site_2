import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetReleaseDetail } from "@/lib/cabinet/release-detail"
import { getReleaseStageDates } from "@/lib/cabinet/release-stage-dates"
import { inspectReleaseAudio } from "@/lib/cabinet/release-audio"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { getReleasePricing } from "@/lib/release-pricing-server"
import { checkUploadArtistSlots } from "@/lib/cabinet-upload-artist-policy"
import { getReleaseById, isReleaseEditableStatus, updateRelease, deleteRelease } from "@/lib/releases"
import { getTracksByReleaseId, updateTrack } from "@/lib/tracks"
import { looksLikeAudioFileBaseName } from "@/lib/track-display-name"
import { isCoverAiLevel, parseCoverAiLevel } from "@/lib/cover-ai-level"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const token = getCabinetToken(_request)
  const session = getCabinetSession(token)
  if (!session) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })

  const { id } = await params
  const pricingRequested = _request.nextUrl.searchParams.get("pricing") === "1"
  const includeLegacy = !pricingRequested && _request.nextUrl.searchParams.get("detail") === "1"
  const detail = await getCabinetReleaseDetail(session.email, id, includeLegacy)
  if (!detail) {
    return NextResponse.json({ error: "Релиз не найден" }, { status: 404 })
  }

  const { release, tracks } = detail
  if (release && pricingRequested) {
    const user = await getCabinetUserByEmail(session.email)
    if (!user) return NextResponse.json({ error: "Пользователь не найден" }, { status: 404 })
    const pricing = await getReleasePricing(release, user.id)
    return NextResponse.json({ release, tracks, pricing: pricing.ok ? pricing.context : null,
      pricingError: pricing.ok ? undefined : pricing.error }, { headers: { "Cache-Control": "private, no-store" } })
  }
  const stageDates = await getReleaseStageDates(release, tracks)
  const audio = includeLegacy ? await inspectReleaseAudio(release, tracks, stageDates.released) : undefined
  return NextResponse.json({ ...detail, stageDates, audio }, { headers: { "Cache-Control": "private, no-store" } })
}

export async function DELETE(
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

  if (release.status !== "draft") {
    return NextResponse.json({ error: "Удалить можно только черновик" }, { status: 400 })
  }

  try {
    const ok = await deleteRelease(id, session.email)
    if (!ok) {
      return NextResponse.json({ error: "Не удалось удалить релиз" }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("[releases/DELETE]", error)
    return NextResponse.json({ error: "Не удалось удалить релиз" }, { status: 500 })
  }
}

export async function PATCH(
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

  if (!isReleaseEditableStatus(release.status)) {
    return NextResponse.json({ error: "Релиз нельзя редактировать" }, { status: 400 })
  }

  try {
    const body = (await request.json()) as Record<string, unknown>
    if (body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== release.updatedAt) {
      return NextResponse.json({ error: "Релиз изменился в другом окне. Обновите страницу." }, { status: 409 })
    }
    const artistName = typeof body.artistName === "string" ? body.artistName.trim() : undefined

    if (artistName) {
      const user = await getCabinetUserByEmail(session.email)
      if (user) {
        const artistPolicyError = await checkUploadArtistSlots(user, artistName)
        if (artistPolicyError) return NextResponse.json({ error: artistPolicyError }, { status: 400 })
      }
    }

    const patch: Parameters<typeof updateRelease>[1] = {
      releaseDate: typeof body.releaseDate === "string" ? body.releaseDate : body.releaseDate === null ? null : undefined,
      upc: typeof body.upc === "string" ? body.upc : body.upc === null ? null : undefined,
    }
    if (body.kind === "album" || body.kind === "single") patch.kind = body.kind
    if (typeof body.title === "string") patch.title = body.title
    if (typeof body.artistName === "string") patch.artistName = body.artistName.trim()
    if (typeof body.labelName === "string") patch.labelName = body.labelName.trim()
    if (typeof body.wizardStep === "number") patch.wizardStep = body.wizardStep
    if (body.addons && typeof body.addons === "object") patch.addons = body.addons as typeof release.addons
    if (typeof body.requestAiCover === "boolean") patch.requestAiCover = body.requestAiCover
    if (body.coverCreatedWithAi === null) {
      patch.coverCreatedWithAi = null
    } else if (isCoverAiLevel(body.coverCreatedWithAi) || typeof body.coverCreatedWithAi === "boolean") {
      patch.coverCreatedWithAi = parseCoverAiLevel(body.coverCreatedWithAi)
    }
    if (typeof body.acceptShortReleaseDate === "boolean") {
      patch.acceptShortReleaseDate = body.acceptShortReleaseDate
    }

    const updated = await updateRelease(id, patch, release.updatedAt)
    if (!updated) {
      return NextResponse.json({ error: "Релиз изменился. Обновите страницу." }, { status: 409 })
    }

    // Сингл: если в track_name осталось имя WAV - подтянуть название релиза.
    if (updated.kind === "single" && typeof patch.title === "string") {
      const title = patch.title.trim()
      if (title) {
        const tracks = await getTracksByReleaseId(id)
        const only = tracks[0]
        if (
          only &&
          tracks.length === 1 &&
          looksLikeAudioFileBaseName(only.trackName, only.artistName)
        ) {
          await updateTrack(only.id, { trackName: title })
        }
      }
    }

    return NextResponse.json({ release: updated })
  } catch (error) {
    console.error("[releases/PATCH]", error)
    return NextResponse.json({ error: "Не удалось сохранить релиз" }, { status: 500 })
  }
}
