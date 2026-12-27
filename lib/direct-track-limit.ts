import { createAlbum } from "./albums"
import { checkUploadArtistSlots, getUploadArtistPolicyViolationWithSlots } from "./cabinet-upload-artist-policy"
import { getCabinetUserByEmail, type CabinetUser } from "./cabinet-users"
import { withTransaction } from "./database"
import { chargeFixPackCreditsForTracks } from "./fix-pack-moderation-credits"
import { shouldDeductFixPackCreditsOnUpload } from "./fix-pricing-legacy"
import { legacyDateError } from "./legacy-draft-pricing"
import { quoteRelease } from "./release-pricing"
import { checkSubscriptionTrackLimit } from "./subscription-track-limit-server"
import { isTrackUploadWithinLimit, subscriptionTrackLimitError } from "./subscription-track-limits"
import { createTrack, getTracksByUserId, removeUnreferencedMedia, type CreateTrackInput, type Track } from "./tracks"

/** До записи медиа не занимаем свободный слот. У Fix остаётся своя проверка. */
export async function checkDirectTrackUpload(user: CabinetUser, artistName: string, tracksToAdd: number) {
  if (user.subscriptionName === "Fix") {
    const tracks = await getTracksByUserId(user.email)
    const result = isTrackUploadWithinLimit(user, artistName, tracks, [], tracksToAdd)
    return result.allowed ? null : { status: 403, error: subscriptionTrackLimitError(result.limit ?? 0) }
  }
  const error = await checkUploadArtistSlots(user, artistName)
  if (error) return { status: 400, error }
  return checkSubscriptionTrackLimit(user, { artistName, tracksToAdd })
}

/** Старые прямые загрузки используют ту же блокировку владельца, что и мастер релизов. */
export async function saveDirectTracks(
  owner: CabinetUser,
  inputs: CreateTrackInput[],
  albumInput?: Parameters<typeof createAlbum>[0],
) {
  const result = await withTransaction(async client => {
    const user = await getCabinetUserByEmail(owner.email, { lockIn: client })
    if (!user || user.id !== owner.id || user.subscriptionName !== owner.subscriptionName) {
      return { ok: false, status: 409, error: "Подписка изменилась. Обновите страницу." } as const
    }
    const artistName = albumInput?.artistName ?? inputs[0]?.artistName
    if (!artistName || inputs.some(input => input.artistName !== artistName)) {
      return { ok: false, status: 400, error: "Проверьте исполнителя треков." } as const
    }
    // У прямой отправки нет заказа. albums/init только готовит файлы, оплату проверяет finalize.
    const submitted = inputs.filter(input => input.status === "on_moderation")
    if (submitted.length) {
      const releaseDate = albumInput?.releaseDate ?? submitted[0].releaseDate
      const dateError = legacyDateError(releaseDate, false)
      if (dateError) return { ok: false, status: 400, error: dateError } as const
      if (quoteRelease({ releaseDate, addons: {} }).amountRub > 0) {
        return { ok: false, status: 400, error: "Для платного срока оформите и оплатите релиз через мастер загрузки." } as const
      }
    }
    const limit = await checkSubscriptionTrackLimit(user, { artistName, tracksToAdd: inputs.length }, client)
    if (limit) return limit
    const error = await getUploadArtistPolicyViolationWithSlots(user, artistName, client)
    if (error) return { ok: false, status: 409, error } as const

    const charge = shouldDeductFixPackCreditsOnUpload(user)
    if (charge && !await chargeFixPackCreditsForTracks(client, user, submitted.map(() => ({ fixPackCreditsCharged: false })))) {
      return { ok: false, status: 403, error: "Недостаточно оплаченных треков Fix" } as const
    }
    const album = albumInput ? await createAlbum({ ...albumInput, userId: user.email }, client) : undefined
    const tracks: Track[] = []
    for (const input of inputs) {
      tracks.push(await createTrack({
        ...input, userId: user.email, albumId: album?.id,
        fixPackCreditsCharged: charge && input.status === "on_moderation",
      }, client))
    }
    return { ok: true, tracks, album } as const
  })

  // Удаляем подготовленные файлы только после подтверждённого отказа, не при потере ответа COMMIT.
  if (!result.ok) {
    const files = new Set(inputs.flatMap(t => [t.audioPath, t.coverPath]))
    for (const file of files) await removeUnreferencedMedia(file, owner.id)
  }
  return result
}
