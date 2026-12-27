import { NextRequest, NextResponse } from "next/server"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import {
  assertFixPackCreditsForTracks,
} from "@/lib/fix-pack-credits"
import { checkLegacyAlbumArtists, isPendingLegacyTrack, resubmitLegacyTracks } from "@/lib/legacy-track-submission"
import { listActiveCabinetArtistSubscriptionsByUserId } from "@/lib/cabinet-artist-subscriptions"
import { checkProfileCompleteForUpload } from "@/lib/cabinet-upload-profile-gate"
import { checkKycVerifiedForDistribution } from "@/lib/cabinet-kyc-gate"
import { getUploadDraftByAlbumId, removeUploadDraftFiles } from "@/lib/upload-drafts"
import { getLegacyAlbumContext, getLegacyDraftPricing, legacyDateError } from "@/lib/legacy-draft-pricing"
import { quoteRelease } from "@/lib/release-pricing"
import { validateWavFormatFromFilePath } from "@/lib/node-wav-validation"
import { applySharedAlbumReleaseDate } from "@/lib/album-release-date-sync"
import { toCabinetTracks } from "@/lib/cabinet-track-view"

/**
 * Шаг 3: проверка WAV всех треков альбома и отправка уведомления в Telegram
 * (после пошаговой загрузки аудио на /track-audio).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ albumId: string }> }
) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  }

  const { albumId } = await params

  try {
    const user = await getCabinetUserByEmail(session.email)
    if (!user || (user.subscriptionName !== "Fix" && !(await listActiveCabinetArtistSubscriptionsByUserId(user.id)).length)) {
      return NextResponse.json(
        {
          error:
            "Для загрузки треков необходима активная подписка. Обратитесь к администратору для подключения тарифа.",
        },
        { status: 403 }
      )
    }

    const profileGate = checkProfileCompleteForUpload(user)
    if (profileGate) {
      return NextResponse.json(profileGate.body, { status: profileGate.status })
    }
    const kycGate = checkKycVerifiedForDistribution(user)
    if (kycGate) {
      return NextResponse.json(kycGate.body, { status: kycGate.status })
    }

    const albumDraft = await getUploadDraftByAlbumId(albumId)
    if (albumDraft && (albumDraft.kind !== "album" || albumDraft.userId.toLowerCase() !== session.email.toLowerCase())) {
      return NextResponse.json({ error: "Альбом не найден" }, { status: 404 })
    }
    const pricing = albumDraft ? await getLegacyDraftPricing(albumDraft, user.id, true) : null
    if (pricing && !pricing.ok) return NextResponse.json({ error: pricing.error }, { status: pricing.status })
    const context = pricing?.album ?? await getLegacyAlbumContext(albumId, session.email)
    if (!context.ok) return NextResponse.json({ error: context.error }, { status: context.status })
    const { album, tracks } = context
    tracks.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    const pendingTracks = tracks.filter(isPendingLegacyTrack)
    // albums/init создаёт треки до оформления заказа. Срок первой отправки всё равно платный по тарифу.
    const amountRub = pricing?.quote.amountRub ?? (pendingTracks.length && !context.confirmed
      ? quoteRelease({ releaseDate: context.date, addons: {} }).amountRub : 0)
    if (amountRub > 0) {
      return NextResponse.json({ error: "Сначала оплатите выбранные услуги или изменение срока." }, { status: 400 })
    }
    if (pendingTracks.length > 0) {
      const releaseDateToValidate = pricing?.releaseDate ?? context.date
      const releaseDateError = legacyDateError(releaseDateToValidate, pricing?.quote.dateRetained ?? context.confirmed)
      if (releaseDateError) {
        return NextResponse.json({ error: releaseDateError }, { status: 400 })
      }
      const creditsGate = assertFixPackCreditsForTracks(user, pendingTracks)
      if (!creditsGate.ok) {
        return NextResponse.json({ error: creditsGate.error }, { status: 403 })
      }
      const blocked = await checkLegacyAlbumArtists(user, pendingTracks)
      if (blocked) return NextResponse.json(blocked, { status: blocked.status })

      if (releaseDateToValidate) {
        try {
          await applySharedAlbumReleaseDate({
            albumId,
            releaseDate: releaseDateToValidate,
          })
        } catch (error) {
          console.error("Error syncing album release date:", error)
          return NextResponse.json(
            { error: "Не удалось обновить дату релиза альбома у всех треков" },
            { status: 500 }
          )
        }
      }
    }

    for (const t of tracks) {
      try {
        const wavError = await validateWavFormatFromFilePath(t.audioPath)
        if (wavError) {
          return NextResponse.json(
            {
              error: `Трек "${t.trackName}": ${wavError} Загрузите корректный WAV.`,
            },
            { status: 400 }
          )
        }
      } catch {
        return NextResponse.json(
          { error: `Не удалось прочитать файл трека "${t.trackName}". Загрузите аудио ещё раз.` },
          { status: 400 }
        )
      }
    }

    const submitted = await resubmitLegacyTracks(user, { albumId, tracks, draft: albumDraft })
    if (!submitted.ok) {
      return NextResponse.json(submitted, { status: submitted.status })
    }
    if (albumDraft && albumDraft.status !== "finalized") await removeUploadDraftFiles(albumDraft)

    return NextResponse.json({
      album,
      tracks: toCabinetTracks(submitted.tracks),
    })
  } catch (error) {
    console.error("Error finalizing album upload:", error)
    return NextResponse.json(
      { error: "Не удалось завершить загрузку альбома" },
      { status: 500 }
    )
  }
}
