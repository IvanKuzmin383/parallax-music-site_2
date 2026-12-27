import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { assertFixPackCreditsForTracks } from "@/lib/fix-pack-credits"
import { shouldDeductFixPackCreditsOnUpload } from "@/lib/fix-pricing-legacy"
import { countTracksNeedingFixPackCharge } from "@/lib/fix-pack-moderation-credits"
import { checkUploadArtistSlots, getUploadArtistPolicyViolationWithSlots } from "@/lib/cabinet-upload-artist-policy"
import {
  addonBundleItemsFromUploadDraftPayload,
  assertUploadDraftBundlePayment,
  uploadDraftRequiredPaymentRub,
} from "@/lib/cabinet-upload-draft-addons"
import { validateCabinetCoverImageFromFilePath } from "@/lib/cabinet-cover-validation"
import { createAlbum } from "@/lib/albums"
import { getEffectiveReleaseLabelName } from "@/lib/release-label"
import { parseCoverAiLevel } from "@/lib/cover-ai-level"
import { isShortReleaseDate } from "@/lib/release-date-tiers"
import {
  getReleaseById,
  findUserReleaseOccupyingDate,
  releasePayloadForPricing,
  isReleaseEditableStatus,
  type Release,
} from "@/lib/releases"
import { RELEASE_DATE_OCCUPIED_MESSAGE, parseLocalDateFromYyyyMmDd, validateReleaseDateYyyyMmDd } from "@/lib/release-date-validation"
import { validateTrackMetadata } from "@/lib/track-meta-validation"
import { validateTrackAiLabeling } from "@/lib/track-ai-labeling"
import {
  getTracksByReleaseId,
  type Track,
} from "@/lib/tracks"
import { clientExecute, clientQuery, withTransaction } from "@/lib/database"
import { archiveModerationNote, serializeModerationNotesHistory } from "@/lib/moderation-note-history"
import { acceptsCurrentOffer, recordLicenseAcceptanceForTrack } from "@/lib/legal-acceptance"
import { validateWavFormatFromFilePath } from "@/lib/node-wav-validation"
import { promises as fs } from "fs"
import path from "path"

/** Одинаковая сумма не означает одинаковый состав услуг. */
export function matchesReleaseBundle(payload: ReturnType<typeof releasePayloadForPricing>, orderPayload: string | null) {
  if (!orderPayload) return false
  try {
    const original = JSON.parse(orderPayload)
    return Boolean(original) && JSON.stringify(addonBundleItemsFromUploadDraftPayload(original)) ===
      JSON.stringify(addonBundleItemsFromUploadDraftPayload(payload))
  } catch {
    return false
  }
}

export type SubmitReleaseContext = {
  consentOffer: boolean
  offerHash: string
  expectedUpdatedAt: string
  expectedAmountRub: number
  clientIp?: string | null
  userAgent?: string | null
}

export type SubmitReleaseResult =
  | { ok: true; release: Release; tracks: Track[] }
  | { ok: false; error: string; status: number }

export async function submitReleaseToModeration(
  releaseId: string,
  context: SubmitReleaseContext,
  options?: { preparePayment: true }
): Promise<SubmitReleaseResult> {
  const release = await getReleaseById(releaseId)
  if (!release) return { ok: false, error: "Релиз не найден", status: 404 }

  if (release.status === "on_moderation") {
    return { ok: true, release, tracks: await getTracksByReleaseId(releaseId) }
  }

  const isResubmitAfterRevision =
    release.status === "upload_pending" || release.status === "rejected"

  if (!acceptsCurrentOffer(context.consentOffer, context.offerHash)) {
    return { ok: false, error: "Обновите страницу и подтвердите актуальную редакцию оферты", status: 409 }
  }
  if (release.updatedAt !== context.expectedUpdatedAt) {
    return { ok: false, error: "Релиз изменился. Обновите страницу и проверьте данные.", status: 409 }
  }
  if (!isReleaseEditableStatus(release.status)) {
    return { ok: false, error: "Релиз уже отправлен", status: 400 }
  }

  const title = release.title.trim()
  const artistName = release.artistName.trim()
  if (!title) return { ok: false, error: "Укажите название релиза", status: 400 }
  if (!artistName) return { ok: false, error: "Укажите имя артиста / название группы", status: 400 }
  if (!release.releaseDate) return { ok: false, error: "Укажите желаемую дату релиза", status: 400 }

  const occupying = await findUserReleaseOccupyingDate(
    release.userId,
    release.releaseDate,
    release.id,
    artistName
  )
  if (occupying) {
    return { ok: false, error: RELEASE_DATE_OCCUPIED_MESSAGE, status: 400 }
  }

  if (!parseCoverAiLevel(release.coverCreatedWithAi)) {
    return {
      ok: false,
      error: "Укажите, создана ли обложка при помощи ИИ",
      status: 400,
    }
  }

  const releaseDateObj = parseLocalDateFromYyyyMmDd(release.releaseDate)
  if (!releaseDateObj) return { ok: false, error: "Неверная дата релиза", status: 400 }
  if (!isResubmitAfterRevision) {
    const dateError = validateReleaseDateYyyyMmDd(release.releaseDate)
    if (dateError) return { ok: false, error: dateError, status: 400 }
  }
  if (
    isShortReleaseDate(releaseDateObj) &&
    !release.acceptShortReleaseDate
  ) {
    return {
      ok: false,
      error: "Подтвердите согласие на короткий срок релиза",
      status: 400,
    }
  }

  const hasCover = Boolean(release.coverPath)
  const hasAiCover = release.requestAiCover || Boolean(release.addons?.trackCover?.enabled)
  if (!hasCover && !hasAiCover) {
    return {
      ok: false,
      error: "Загрузите обложку или выберите услугу AI-обложки",
      status: 400,
    }
  }

  if (hasCover) {
    try {
      const stat = await fs.stat(release.coverPath)
      const ext = path.extname(release.coverPath).replace(".", "").toLowerCase() || "jpg"
      const coverError = await validateCabinetCoverImageFromFilePath(
        release.coverPath,
        ext,
        stat.size
      )
      if (coverError) return { ok: false, error: coverError, status: 400 }
    } catch {
      return { ok: false, error: "Файл обложки не найден", status: 400 }
    }
  }

  const tracks = await getTracksByReleaseId(releaseId)
  const minTracks = release.kind === "album" ? 2 : 1
  if (tracks.length < minTracks) {
    return {
      ok: false,
      error: release.kind === "album" ? "Альбом должен содержать минимум 2 трека" : "Загрузите аудиофайл",
      status: 400,
    }
  }

  if (release.kind === "single" && tracks.length !== 1) {
    return { ok: false, error: "Сингл может содержать только один трек", status: 400 }
  }

  for (const track of tracks) {
    const metaError = validateTrackMetadata(track)
    if (metaError) return { ok: false, error: metaError, status: 400 }
    const aiError = validateTrackAiLabeling(track.aiLabeling)
    if (aiError) {
      const label = track.trackName.trim() || "Трек"
      return { ok: false, error: `${aiError} ("${label}")`, status: 400 }
    }
    try {
      await fs.access(track.audioPath)
    } catch {
      return { ok: false, error: `Файл аудио "${track.trackName}" не найден`, status: 400 }
    }
    const wavError = await validateWavFormatFromFilePath(track.audioPath)
    if (wavError) return { ok: false, error: `"${track.trackName}": ${wavError}`, status: 400 }
  }

  const pricingPayload = releasePayloadForPricing(release)
  const requiredRub = await uploadDraftRequiredPaymentRub(pricingPayload)

  if (!Number.isFinite(requiredRub) || requiredRub !== context.expectedAmountRub) {
    return { ok: false, error: "Стоимость изменилась. Обновите страницу и проверьте итог.", status: 409 }
  }
  if (requiredRub > 0 && !options?.preparePayment && !isResubmitAfterRevision) {
    const paymentGate = await assertUploadDraftBundlePayment(pricingPayload, release.bundleOrderId)
    if (!paymentGate.ok) {
      return { ok: false, error: paymentGate.error, status: 400 }
    }
  }

  const user = await getCabinetUserByEmail(release.userId)
  if (!user) return { ok: false, error: "Пользователь не найден", status: 404 }

  const artistPolicyErr = await checkUploadArtistSlots(user, artistName)
  if (artistPolicyErr) return { ok: false, error: artistPolicyErr, status: 400 }

  if (!isResubmitAfterRevision) {
    const creditsGate = assertFixPackCreditsForTracks(user, tracks)
    if (!creditsGate.ok) return { ok: false, error: creditsGate.error, status: 403 }
  }

  if (options?.preparePayment) return { ok: true, release, tracks }

  const releaseLabelName = getEffectiveReleaseLabelName(release.labelName, user.subscriptionName)
  const upc = release.upc?.trim() || undefined
  const needsAiCover = !hasCover && hasAiCover

  const charge = !isResubmitAfterRevision && shouldDeductFixPackCreditsOnUpload(user)
  const creditCount = charge ? countTracksNeedingFixPackCharge(tracks) : 0
  const conflict = { ok: false, error: "Релиз изменился. Обновите страницу и проверьте данные.", status: 409 } as const
  const result = await withTransaction<SubmitReleaseResult>(async (client) => {
    // Одинаковый порядок блокировок для отправок разных релизов одного артиста.
    const [account] = await clientQuery<{ subscription_name: string | null }>(
      client, "SELECT subscription_name FROM cabinet_users WHERE id = ? FOR UPDATE", [user.id]
    )
    if (!account || (account.subscription_name ?? undefined) !== user.subscriptionName) return conflict
    const saved = await getReleaseById(releaseId, client)
    if (!saved || saved.userId !== release.userId) return conflict
    const lockedTracks = await getTracksByReleaseId(releaseId, client)
    if (saved.status === "on_moderation") return { ok: true, release: saved, tracks: lockedTracks }
    if (
      saved.updatedAt !== release.updatedAt || saved.status !== release.status ||
      saved.bundleOrderId !== release.bundleOrderId || lockedTracks.length !== tracks.length ||
      lockedTracks.some((t, i) => t.id !== tracks[i].id || t.updatedAt !== tracks[i].updatedAt)
    ) return conflict

    if (await findUserReleaseOccupyingDate(saved.userId, saved.releaseDate!, releaseId, artistName, client)) {
      return { ok: false, error: RELEASE_DATE_OCCUPIED_MESSAGE, status: 409 }
    }
    if (requiredRub > 0 && !isResubmitAfterRevision) {
      const [paid] = await clientQuery<{ upload_addon_bundle_payload_json: string | null }>(
        client,
        `SELECT upload_addon_bundle_payload_json FROM orders WHERE id = ? AND release_id = ? AND user_id = ?
         AND status = 'paid' AND order_type = 'upload_addon_bundle'
         AND total_amount::numeric >= ?
         AND NOT EXISTS (SELECT 1 FROM wallet_order_fulfillments w
                         WHERE w.order_id = orders.id AND w.state <> 'completed') FOR SHARE`,
        [saved.bundleOrderId, releaseId, user.id, requiredRub]
      )
      if (!paid || !matchesReleaseBundle(pricingPayload, paid.upload_addon_bundle_payload_json)) {
        return { ok: false, error: "Проверьте статус и состав оплаченных услуг в поддержке", status: 409 }
      }
    }

    // Слот закрепляется только при финальной отправке, после всех проверок.
    // На Fix эта проверка не меняет слоты и используется отдельный счётчик.
    const slotError = await getUploadArtistPolicyViolationWithSlots(user, artistName, client)
    if (slotError) return { ok: false, error: slotError, status: 409 }

    if (creditCount > 0) {
      const charged = await clientExecute(
        client,
        `UPDATE cabinet_users SET purchased_tracks_balance = purchased_tracks_balance - ?
         WHERE id = ? AND purchased_tracks_balance >= ?`,
        [creditCount, user.id, creditCount]
      )
      if (!charged) return { ok: false, error: "Недостаточно оплаченных треков Fix", status: 403 }
    }
    // После первого изменения все ошибки должны приводить к откату.
    let albumId = release.albumId
    if (release.kind === "album" && !albumId) {
      const album = await createAlbum({
        userId: release.userId, title, artistName, labelName: releaseLabelName,
        coverPath: release.coverPath, releaseDate: release.releaseDate,
      }, client)
      albumId = album.id
    }

    const occurredAtIso = new Date().toISOString()
    for (const track of lockedTracks) {
      const note = isResubmitAfterRevision && track.moderationNote?.trim()
      const history = note
        ? archiveModerationNote(track.moderationNotesHistory, note, release.status)
        : track.moderationNotesHistory ?? []
      const changed = await clientExecute(client,
        `UPDATE tracks SET status = 'on_moderation', track_name = ?, artist_name = ?,
          label_name = ?, cover_path = ?, needs_ai_cover = ?, release_date = ?, upc = ?,
          album_id = ?, moderation_note = ?, moderation_notes_json = ?, fix_pack_credits_charged = ?,
          updated_at = NOW() WHERE id = ? AND release_id = ?`,
        [track.trackName.trim(), artistName, releaseLabelName, release.coverPath, needsAiCover,
          release.releaseDate, upc ?? track.upc ?? null, albumId ?? track.albumId ?? null,
          note ? null : track.moderationNote ?? null, serializeModerationNotesHistory(history),
          charge || track.fixPackCreditsCharged, track.id, releaseId]
      )
      if (changed !== 1) throw new Error("Не удалось обновить трек")
      await recordLicenseAcceptanceForTrack(client, {
        userEmail: release.userId, trackId: track.id, occurredAtIso,
        clientIp: context.clientIp ?? null, userAgent: context.userAgent ?? null,
        acceptedOfferHash: context.offerHash,
      })
    }
    const changed = await clientExecute(client,
      `UPDATE releases SET status = 'on_moderation', album_id = ?, label_name = ?,
        updated_at = NOW() WHERE id = ?`, [albumId ?? null, releaseLabelName, releaseId]
    )
    const updated = await getReleaseById(releaseId, client)
    if (changed !== 1 || !updated) throw new Error("Не удалось обновить релиз")
    return { ok: true, release: updated, tracks: await getTracksByReleaseId(releaseId, client) }
  })
  if (!result.ok) return result

  const { tryCreateReleaseEntityVersion } = await import("@/lib/release-entity-versions")
  await tryCreateReleaseEntityVersion({
    releaseId,
    reason: isResubmitAfterRevision ? "resubmit_after_revision" : "submit_moderation",
    actor: release.userId,
  })

  try {
    const { resolveCabinetUserId } = await import("@/lib/cabinet-notifications")
    const { tryEvaluateAchievements } = await import("@/lib/cabinet-achievements")
    const uid = await resolveCabinetUserId(release.userId)
    await tryEvaluateAchievements(uid)
  } catch {
    // ignore
  }

  return result
}
