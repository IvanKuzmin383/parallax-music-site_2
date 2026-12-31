import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"
import path from "node:path"
import { getCabinetToken, getCabinetSession } from "@/lib/cabinet-auth"
import { getCabinetUserByEmail } from "@/lib/cabinet-users"
import { checkProfileCompleteForUpload } from "@/lib/cabinet-upload-profile-gate"
import { checkKycVerifiedForDistribution } from "@/lib/cabinet-kyc-gate"
import { getEffectiveTrackLimit } from "@/lib/subscription-plans"
import { checkDirectTrackUpload, saveDirectTracks } from "@/lib/direct-track-limit"
import { getTracksByUserId } from "@/lib/tracks"
import { getAudioDir, getCoversDir, GENRES, TRACK_MOODS } from "@/lib/tracks"
import { normalizeStreamingScope, STREAMING_SCOPES } from "@/lib/track-constants"
import { musicRightsRequiresAiService } from "@/lib/track-constants"
import { withTransaction } from "@/lib/database"
import { getClientIp, getUserAgent, tryRecordLicenseAcceptanceForTrack } from "@/lib/legal-acceptance"
import type { NewTrackFile } from "@/lib/new-track-files"
import {
  MultipartRequestError,
  parseMultipartRequestStream,
} from "@/lib/node-streaming-multipart"
import { validateWavFormatFromFilePath } from "@/lib/node-wav-validation"
import { isYyyyMmDdReleaseWeekend } from "@/lib/release-date-validation"
import { validateCabinetCoverImageFromFilePath } from "@/lib/cabinet-cover-validation"
import { getEffectiveReleaseLabelName } from "@/lib/release-label"
import { MAX_CABINET_WAV_BYTES, cabinetWavMaxSizeError } from "@/lib/cabinet-wav-upload-limits"
import { toCabinetTrack, toCabinetTracks } from "@/lib/cabinet-track-view"

const MAX_AUDIO_SIZE = MAX_CABINET_WAV_BYTES

export async function GET(request: NextRequest) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  }

  try {
    const tracks = await getTracksByUserId(session.email)
    return NextResponse.json({ tracks: toCabinetTracks(tracks) })
  } catch (error) {
    console.error("Error fetching cabinet tracks:", error)
    return NextResponse.json(
      { error: "Не удалось загрузить треки" },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  const token = getCabinetToken(request)
  const session = getCabinetSession(token)
  if (!session) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 })
  }

  try {
    const user = await getCabinetUserByEmail(session.email)
    if (!user) {
      return NextResponse.json(
        {
          error:
            "Для загрузки треков необходима активная подписка. Обратитесь к администратору для подключения тарифа.",
        },
        { status: 403 }
      )
    }
    if (getEffectiveTrackLimit(user) === 0) {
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

    const multipart = await parseMultipartRequestStream(request, {
      maxFiles: 2,
      maxFields: 40,
      maxFileSizeBytes: MAX_AUDIO_SIZE,
      maxFieldSizeBytes: 128 * 1024,
    })
    try {
      const consentOfferLicense = multipart.getField("consentOfferLicense")
      if (consentOfferLicense !== "true") {
        return NextResponse.json(
          {
            error:
              "Необходимо подтвердить согласие и ознакомление с публичной офертой и лицензионными условиями",
          },
          { status: 400 }
        )
      }

      const trackName = multipart.getField("trackName")?.trim()
      const artistName = multipart.getField("artistName")?.trim()
      const labelNameRaw = multipart.getField("labelName")
      const genre = multipart.getField("genre")
      const mood = multipart.getField("mood")?.trim() ?? ""
      const shortDescription = multipart.getField("shortDescription")?.trim() ?? ""
      const lyricsText = multipart.getField("lyricsText")?.trim() ?? ""
      const lyricsAuthor = multipart.getField("lyricsAuthor")?.trim() ?? ""
      const musicAuthor = multipart.getField("musicAuthor")?.trim() ?? ""
      const musicRights = multipart.getField("musicRights")?.trim() ?? ""
      const musicAiService = multipart.getField("musicAiService")?.trim() ?? ""
      const isInstrumentalRaw = multipart.getField("isInstrumental")
      const lyricsRights = multipart.getField("lyricsRights")?.trim() ?? ""
      const performanceRights = multipart.getField("performanceRights")?.trim() ?? ""
      const backingAuthor = multipart.getField("backingAuthor")?.trim() ?? ""
      const tiktokSoundStartRaw = multipart.getField("tiktokSoundStartSec")?.trim() ?? ""
      const tiktokSoundStartSec =
        tiktokSoundStartRaw === ""
          ? null
          : Number.isFinite(Number(tiktokSoundStartRaw))
            ? Math.max(0, Math.trunc(Number(tiktokSoundStartRaw)))
            : null
      const releaseDateStr = multipart.getField("releaseDate")
      const streamingScopeRaw = multipart.getField("streamingScope")?.trim() ?? "all"
      const streamingScope = normalizeStreamingScope(streamingScopeRaw)
      const audioFile = multipart.getFile("audio")
      const coverFile = multipart.getFile("cover")
      const requestAiCover = multipart.getField("requestAiCover") === "true"
      const labelName = getEffectiveReleaseLabelName(labelNameRaw, user.subscriptionName)

      if (requestAiCover) {
        return NextResponse.json(
          {
            error:
              "Заказ ИИ-обложки доступен только через форму загрузки в кабинете с оплатой услуги",
          },
          { status: 400 }
        )
      }

      if (!trackName || !artistName || !genre || !audioFile || !releaseDateStr) {
        return NextResponse.json(
          {
            error:
              "Обязательные поля: название трека, исполнитель, жанр, дата публикации, аудио (WAV), обложка или заказ ИИ-обложки",
          },
          { status: 400 }
        )
      }

      if (requestAiCover && coverFile && coverFile.size > 0) {
        return NextResponse.json(
          {
            error:
              "При заказе ИИ-обложки не прикрепляйте файл обложки. Снимите галочку, если хотите загрузить свою обложку.",
          },
          { status: 400 }
        )
      }

      if (!requestAiCover && (!coverFile || coverFile.size === 0)) {
        return NextResponse.json(
          { error: "Загрузите обложку или отметьте 'Сделать ИИ обложку'" },
          { status: 400 }
        )
      }
      const gate = await checkDirectTrackUpload(user, artistName, 1)
      if (gate) return NextResponse.json(gate, { status: gate.status })
      if (!TRACK_MOODS.includes(mood as (typeof TRACK_MOODS)[number])) {
        return NextResponse.json(
          { error: "Поле \"Настроение трека\" обязательно для заполнения" },
          { status: 400 }
        )
      }
      if (shortDescription.length < 2) {
        return NextResponse.json(
          { error: "Поле \"Краткое описание трека\" обязательно для заполнения" },
          { status: 400 }
        )
      }
      const musicRightsAllowed = [
        "Музыка написана мной. Есть проект",
        "Сгенерирована в ИИ (платно)",
        "Сгенерирована в ИИ (бесплатно)",
        "Купил музыку. Есть договор/чек",
        "Скачал в интернете бесплатно",
      ]
      const lyricsRightsAllowed = [
        "Являюсь автором текста",
        "Является общественным достоянием",
        "Текст сгенерирован ИИ",
        "Купил текст. Есть договор/чек",
        "Скачал в интернете бесплатно",
      ]
      const performanceRightsAllowed = [
        "Являюсь исполнителем песни",
        "Исполнитель ИИ",
        "Исполнитель другой человек. Являюсь правообладалетелем",
      ]
      if (!musicRightsAllowed.includes(musicRights)) {
        return NextResponse.json(
          { error: "Поле \"Права на музыку\" обязательно для заполнения" },
          { status: 400 }
        )
      }
      if (musicRightsRequiresAiService(musicRights) && musicAiService.length < 2) {
        return NextResponse.json(
          { error: "Укажите название/ссылку на ИИ сервис" },
          { status: 400 }
        )
      }
      if (isInstrumentalRaw !== "true" && isInstrumentalRaw !== "false") {
        return NextResponse.json(
          { error: "Поле \"Это инструментал\" обязательно для заполнения" },
          { status: 400 }
        )
      }
      const isInstrumental = isInstrumentalRaw === "true"
      if (!isInstrumental) {
        if (!lyricsRightsAllowed.includes(lyricsRights)) {
          return NextResponse.json(
            { error: "Поле \"Права на текст\" обязательно для заполнения" },
            { status: 400 }
          )
        }
        if (!performanceRightsAllowed.includes(performanceRights)) {
          return NextResponse.json(
            { error: "Поле \"Права на исполнение\" обязательно для заполнения" },
            { status: 400 }
          )
        }
      }

      let releaseDate: string | undefined
      try {
        if (/^\d{4}-\d{2}-\d{2}$/.test(releaseDateStr)) {
          releaseDate = releaseDateStr
        } else {
          const date = new Date(releaseDateStr)
          if (isNaN(date.getTime())) {
            return NextResponse.json(
              { error: "Неверный формат даты публикации" },
              { status: 400 }
            )
          }
          const year = date.getFullYear()
          const month = String(date.getMonth() + 1).padStart(2, "0")
          const day = String(date.getDate()).padStart(2, "0")
          releaseDate = `${year}-${month}-${day}`
        }
      } catch {
        return NextResponse.json(
          { error: "Неверный формат даты публикации" },
          { status: 400 }
        )
      }

      if (releaseDate && isYyyyMmDdReleaseWeekend(releaseDate)) {
        return NextResponse.json(
          {
            error:
              "Дата публикации не может приходиться на выходной день (суббота или воскресенье)",
          },
          { status: 400 }
        )
      }

      if (!GENRES.includes(genre as (typeof GENRES)[number])) {
        return NextResponse.json(
          {
            error:
              "Неверный жанр. Допустимые: Hip-Hop, R&B, Pop, Electronic, Indie Rock, Alternative Rock, Other",
          },
          { status: 400 }
        )
      }

      if (!STREAMING_SCOPES.includes(streamingScope)) {
        return NextResponse.json(
          { error: "Неверное значение поля 'Стриминг-сервисы'" },
          { status: 400 }
        )
      }

      const audioExt = audioFile.originalFilename.toLowerCase().split(".").pop()
      if (audioExt !== "wav") {
        return NextResponse.json(
          { error: "Аудио должно быть в формате WAV" },
          { status: 400 }
        )
      }

      if (audioFile.size > MAX_AUDIO_SIZE) {
        return NextResponse.json(
          { error: cabinetWavMaxSizeError() },
          { status: 400 }
        )
      }

      let coverExt: string | undefined
      if (!requestAiCover && coverFile) {
        coverExt = coverFile.originalFilename.toLowerCase().split(".").pop()
      }

      const trackId = crypto.randomUUID()
      const audioDir = await getAudioDir()

      const audioPath = path.join(audioDir, `${trackId}.wav`)
      const coverPath =
        !requestAiCover && coverExt
          ? path.join(await getCoversDir(), `${trackId}.${coverExt}`)
          : ""

      const wavError = await validateWavFormatFromFilePath(audioFile.tempFilePath)
      if (wavError) {
        return NextResponse.json({ error: wavError }, { status: 400 })
      }

      if (!requestAiCover && coverFile) {
        const coverErr = await validateCabinetCoverImageFromFilePath(
          coverFile.tempFilePath,
          coverExt,
          coverFile.size
        )
        if (coverErr) {
          return NextResponse.json({ error: coverErr }, { status: 400 })
        }
      }

      const files: NewTrackFile[] = [{ source: audioFile.tempFilePath, destination: audioPath }]
      if (!requestAiCover && coverPath && coverFile) {
        files.push({ source: coverFile.tempFilePath, destination: coverPath })
      }

      const result = await saveDirectTracks(user, [{
        userId: session.email,
        trackName,
        artistName,
        labelName,
        genre: genre as (typeof GENRES)[number],
        mood: mood as (typeof TRACK_MOODS)[number],
        shortDescription,
        lyricsText,
        lyricsAuthor,
        musicAuthor,
        musicRights,
        musicAiService,
        lyricsRights: isInstrumental ? "" : lyricsRights,
        performanceRights: isInstrumental ? "" : performanceRights,
        isInstrumental,
        backingAuthor,
        tiktokSoundStartSec,
        coverPath,
        needsAiCover: requestAiCover,
        audioPath,
        status: "on_moderation",
        releaseDate,
        streamingScope,
      }], files)
      if (!result.ok) return NextResponse.json(result, { status: result.status })
      const [track] = result.tracks

      try {
        await withTransaction(async (client) => {
          await tryRecordLicenseAcceptanceForTrack(client, {
            userEmail: track.userId,
            trackId: track.id,
            occurredAtIso: track.createdAt,
            clientIp: getClientIp(request),
            userAgent: getUserAgent(request),
          })
        })
      } catch (legalErr) {
        console.error("[cabinet/tracks] legal acceptance log failed:", legalErr)
      }

      return NextResponse.json({ track: toCabinetTrack(track) }, { status: 201 })
    } finally {
      await multipart.cleanup()
    }
  } catch (error) {
    if (error instanceof MultipartRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error("[cabinet/tracks POST]", { code: (error as NodeJS.ErrnoException)?.code })
    return NextResponse.json(
      { error: "Не удалось загрузить трек" },
      { status: 500 }
    )
  }
}
