"use client"

import { useMemo } from "react"
import { format } from "date-fns"
import { ru } from "date-fns/locale"
import { RELEASE_DATE_OCCUPIED_MESSAGE } from "@/lib/release-date-validation"
import { type ReleaseDateTier, RELEASE_DATE_TIER_LABEL } from "@/lib/release-date-tiers"
import { MAX_AI_MASTERING_TRACKS } from "@/lib/ai-mastering-pricing"
import { VERTICAL_VIDEO_MAX_COUNT } from "@/lib/vertical-video-pricing"
import type { Release, ReleaseKind } from "@/lib/releases"
import { COVER_AI_LEVEL_LABELS, type CoverAiLevel } from "@/lib/cover-ai-level"
import type { Track } from "@/lib/tracks"
import { type TrackStreamingScope } from "@/lib/track-constants"
import { streamingScopeShortLabel } from "@/components/streaming-services-field"
import { getFirstTrackMetadataIssue } from "@/lib/track-meta-validation"
import { wizardFieldId, wizardTrackFieldId } from "@/lib/cabinet-wizard-field-focus"
import {
  aiLabelingModeLabel,
  validateTrackAiLabeling,
} from "@/lib/track-ai-labeling"

export type StepIssue = {
  message: string
  fieldId?: string
  step: number
  trackId?: string
}

type WizardValidationInput = {
  title: string
  artistName: string
  releaseDate: Date | undefined
  dateError: string | null
  releaseDateOccupied: boolean
  selectedReleaseTier: ReleaseDateTier | null
  dateRetained: boolean
  dateRub: number
  showShortDateRisk: boolean
  acceptShortReleaseDate: boolean
  release: Release | null
  kind: ReleaseKind
  tracks: Track[]
  coverPreview: string | null
  requestAiCover: boolean
  coverCreatedWithAi: CoverAiLevel | null
  aiCoverComment: string
  upc: string
  streamingScope: TrackStreamingScope
  addonVerticalVideo: boolean
  addonVerticalVideoCount: number
  addonVerticalVideoComment: string
  addonAiMastering: boolean
  addonAiMasteringCount: number
  addonYandexVideoshot: boolean
  addonYandexVideoshotFileUrl: string
  addonYandexVideoshotCreation: boolean
  addonSpotifyVideoshot: boolean
  paymentTotal: number | null
}

const resolveAlbumMetaFieldFocus = (trackId: string, field: string) => {
  // Поля остаются у каждого трека; групповой блок только массово заполняет их.
  return { fieldId: wizardTrackFieldId(trackId, field), trackId }
}

const resolveAlbumAiFieldFocus = (track: Track) => {
  // Маркировка остаётся у каждого трека; групповой блок только массово заполняет её.
  return {
    fieldId: wizardTrackFieldId(track.id, "aiLabeling"),
    trackId: track.id,
  }
}

export function useReleaseValidation({
  title,
  artistName,
  releaseDate,
  dateError,
  releaseDateOccupied,
  selectedReleaseTier,
  dateRetained,
  dateRub,
  showShortDateRisk,
  acceptShortReleaseDate,
  release,
  kind,
  tracks,
  coverPreview,
  requestAiCover,
  coverCreatedWithAi,
  aiCoverComment,
  upc,
  streamingScope,
  addonVerticalVideo,
  addonVerticalVideoCount,
  addonVerticalVideoComment,
  addonAiMastering,
  addonAiMasteringCount,
  addonYandexVideoshot,
  addonYandexVideoshotFileUrl,
  addonYandexVideoshotCreation,
  addonSpotifyVideoshot,
  paymentTotal,
}: WizardValidationInput) {
  const validateStep1 = (): StepIssue | null => {
    if (!title.trim()) {
      return {
        message: "Укажите название релиза",
        fieldId: wizardFieldId("release-title"),
        step: 1,
      }
    }
    if (!artistName.trim()) {
      return {
        message: "Укажите имя артиста / название группы",
        fieldId: wizardFieldId("release-artist"),
        step: 1,
      }
    }
    if (!releaseDate) {
      return {
        message: "Укажите дату релиза",
        fieldId: wizardFieldId("release-date"),
        step: 1,
      }
    }
    if (dateError || releaseDateOccupied) {
      return {
        message: dateError ?? RELEASE_DATE_OCCUPIED_MESSAGE,
        fieldId: wizardFieldId("release-date"),
        step: 1,
      }
    }
    if (!release?.coverPath && !coverPreview && !requestAiCover) {
      return {
        message: "Загрузите обложку или закажите AI-обложку",
        fieldId: wizardFieldId("release-cover"),
        step: 1,
      }
    }
    if (!coverCreatedWithAi) {
      return {
        message: "Укажите, создана ли обложка при помощи ИИ",
        fieldId: wizardFieldId("cover-created-with-ai"),
        step: 1,
      }
    }
    if (requestAiCover && aiCoverComment.trim().length < 2) {
      return {
        message: "Укажите пожелания / комментарий для AI обложки",
        fieldId: wizardFieldId("ai-cover-comment"),
        step: 1,
      }
    }
    if (showShortDateRisk && !acceptShortReleaseDate) {
      return {
        message: "Подтвердите согласие на короткий срок релиза",
        fieldId: wizardFieldId("accept-short-date"),
        step: 1,
      }
    }
    return null
  }

  const validateStep2 = (): StepIssue | null => {
    const min = kind === "album" ? 2 : 1
    if (tracks.length < min) {
      return {
        message: kind === "album" ? "Загрузите минимум 2 трека" : "Загрузите аудиофайл",
        fieldId: wizardFieldId("release-tracks"),
        step: 2,
      }
    }
    return null
  }

  const validateStep3 = (): StepIssue | null => {
    if (tracks.length === 0) {
      return {
        message: "Сначала загрузите треки на шаге 'Файлы'",
        fieldId: wizardFieldId("release-tracks"),
        step: 2,
      }
    }
    for (const track of tracks) {
      const issue = getFirstTrackMetadataIssue(track, {
        requireAudio: false,
        requireLyricsMatchConfirmed: true,
        lyricsMatchConfirmed: track.lyricsMatchConfirmed === true,
      })
      if (issue) {
        const focus = resolveAlbumMetaFieldFocus(track.id, issue.field)
        return {
          message: issue.message,
          fieldId: focus.fieldId,
          step: 3,
          trackId: focus.trackId,
        }
      }
    }
    return null
  }

  const validateStep4 = (): StepIssue | null => {
    if (tracks.length === 0) {
      return {
        message: "Сначала загрузите треки на шаге 'Файлы'",
        fieldId: wizardFieldId("release-tracks"),
        step: 2,
      }
    }
    for (const track of tracks) {
      const err = validateTrackAiLabeling(track.aiLabeling)
      if (err) {
        const label = track.trackName.trim() || "Трек"
        const focus = resolveAlbumAiFieldFocus(track)
        return {
          message: `${err} ("${label}")`,
          fieldId: focus.fieldId,
          step: 4,
          trackId: focus.trackId,
        }
      }
    }
    return null
  }

  const validateStep5 = (): StepIssue | null => {
    if (addonVerticalVideo && (!Number.isSafeInteger(addonVerticalVideoCount) || addonVerticalVideoCount < 1 || addonVerticalVideoCount > VERTICAL_VIDEO_MAX_COUNT)) {
      return {
        message: `Укажите целое количество видео от 1 до ${VERTICAL_VIDEO_MAX_COUNT}`,
        fieldId: wizardFieldId("vertical-video-count"),
        step: 5,
      }
    }
    if (addonAiMastering && (!Number.isSafeInteger(addonAiMasteringCount) || addonAiMasteringCount < 1 || addonAiMasteringCount > MAX_AI_MASTERING_TRACKS)) {
      return {
        message: `Укажите целое количество треков от 1 до ${MAX_AI_MASTERING_TRACKS}`,
        fieldId: wizardFieldId("ai-mastering-count"),
        step: 5,
      }
    }
    if (requestAiCover && aiCoverComment.trim().length < 2) {
      return {
        message: "Укажите пожелания / комментарий для AI обложки",
        fieldId: wizardFieldId("ai-cover-comment"),
        step: 5,
      }
    }
    if (addonVerticalVideo && addonVerticalVideoComment.trim().length < 2) {
      return {
        message: "Укажите пожелания / комментарий для видео",
        fieldId: wizardFieldId("vertical-video-comment"),
        step: 5,
      }
    }
    if (addonYandexVideoshot) {
      const url = addonYandexVideoshotFileUrl.trim()
      if (url.length < 8 || !/^https?:\/\//i.test(url)) {
        return {
          message: "Укажите ссылку на файлообменник с видеошотом (http/https)",
          fieldId: wizardFieldId("yandex-videoshot-file-url"),
          step: 5,
        }
      }
    }
    return null
  }

  const reviewChecks = useMemo(() => {
    type ReviewCheck = {
      ok: boolean
      label: string
      value?: string
      step: number
      fieldId?: string
      trackId?: string
    }
    const items: ReviewCheck[] = [
      {
        ok: Boolean(artistName.trim()),
        label: "Артист",
        value: artistName.trim() || undefined,
        step: 1,
        fieldId: wizardFieldId("release-artist"),
      },
      {
        ok: Boolean(title.trim()),
        label: "Название релиза",
        value: title.trim() || undefined,
        step: 1,
        fieldId: wizardFieldId("release-title"),
      },
      {
        ok: Boolean(releaseDate && !dateError && !releaseDateOccupied),
        label: "Дата релиза",
        value: releaseDateOccupied
          ? "Дата занята - выберите другую"
          : dateError ?? (releaseDate
            ? format(releaseDate, "dd.MM.yyyy", { locale: ru }) +
              (dateRetained ? " - согласована, без доплаты" : "")
            : undefined),
        step: 1,
        fieldId: wizardFieldId("release-date"),
      },
      {
        ok: kind === "single" || kind === "album",
        label: "Тип",
        value: kind === "single" ? "Сингл" : "Альбом",
        step: 1,
      },
      {
        ok: Boolean(release?.coverPath || coverPreview || requestAiCover),
        label: "Обложка",
        value:
          release?.coverPath || coverPreview
            ? "Загружена"
            : requestAiCover
              ? "Заказана AI-обложка"
              : undefined,
        step: 1,
        fieldId: wizardFieldId("release-cover"),
      },
      {
        ok: Boolean(coverCreatedWithAi),
        label: "Обложка создана при помощи ИИ",
        value: coverCreatedWithAi ? COVER_AI_LEVEL_LABELS[coverCreatedWithAi] : undefined,
        step: 1,
        fieldId: wizardFieldId("cover-created-with-ai"),
      },
    ]

    if (showShortDateRisk) {
      items.push({
        ok: acceptShortReleaseDate,
        label: "Короткий срок релиза",
        value: acceptShortReleaseDate ? "Риск принят" : undefined,
        step: 1,
        fieldId: wizardFieldId("accept-short-date"),
      })
    }

    if (upc.trim()) {
      items.push({ ok: true, label: "UPC / EAN", value: upc.trim(), step: 1 })
    }

    items.push({
      ok: true,
      label: "Стриминг-сервисы",
      value: streamingScopeShortLabel(streamingScope),
      step: 1,
    })

    const minTracks = kind === "album" ? 2 : 1
    items.push({
      ok: tracks.length >= minTracks,
      label: "Треки",
      value:
        tracks.length > 0
          ? tracks.map((t, i) => `${i + 1}. ${t.trackName}`).join("; ")
          : undefined,
      step: 2,
      fieldId: wizardFieldId("release-tracks"),
    })

    for (const t of tracks) {
      const metaIssue = getFirstTrackMetadataIssue(t, {
        requireAudio: false,
        requireLyricsMatchConfirmed: true,
        lyricsMatchConfirmed: t.lyricsMatchConfirmed === true,
      })
      const metaFocus = metaIssue
        ? resolveAlbumMetaFieldFocus(t.id, metaIssue.field)
        : null
      items.push({
        ok: !metaIssue,
        label: `Метаданные: ${t.trackName}`,
        value: metaIssue
          ? metaIssue.message
          : [t.genre, t.mood].filter(Boolean).join(" · ") || undefined,
        step: 3,
        fieldId: metaFocus?.fieldId,
        trackId: metaIssue ? metaFocus?.trackId : t.id,
      })
      const aiErr = validateTrackAiLabeling(t.aiLabeling)
      const aiFocus = resolveAlbumAiFieldFocus(t)
      items.push({
        ok: !aiErr,
        label: `AI-маркировка: ${t.trackName}`,
        value: aiErr ? aiErr : aiLabelingModeLabel(t.aiLabeling?.mode),
        step: 4,
        fieldId: aiFocus.fieldId,
        trackId: aiErr ? aiFocus.trackId : t.id,
      })
    }

    if (requestAiCover) {
      items.push({
        ok: aiCoverComment.trim().length >= 2,
        label: "Услуга",
        value:
          aiCoverComment.trim().length >= 2
            ? "AI обложка для трека"
            : "Укажите пожелания / комментарий для AI обложки",
        step: 5,
        fieldId: wizardFieldId("ai-cover-comment"),
      })
    }
    if (selectedReleaseTier && dateRub > 0 && paymentTotal !== null) {
      items.push({
        ok: true,
        label: "Услуга",
        value: `${RELEASE_DATE_TIER_LABEL[selectedReleaseTier]}: ${dateRub.toLocaleString("ru-RU")} ₽`,
        step: 1,
      })
    }
    if (addonVerticalVideo) {
      items.push({
        ok: addonVerticalVideoComment.trim().length >= 2,
        label: "Услуга",
        value:
          addonVerticalVideoComment.trim().length >= 2
            ? `Видео для трека × ${addonVerticalVideoCount}`
            : "Укажите пожелания / комментарий для видео",
        step: 5,
        fieldId: wizardFieldId("vertical-video-comment"),
      })
    }
    if (addonAiMastering) {
      items.push({
        ok: true,
        label: "Услуга",
        value: `AI мастеринг × ${addonAiMasteringCount}`,
        step: 5,
      })
    }
    if (addonYandexVideoshot) {
      const url = addonYandexVideoshotFileUrl.trim()
      items.push({
        ok: true,
        label: "Услуга",
        value: url ? `Яндекс видеошот · ${url}` : "Яндекс видеошот",
        step: 5,
      })
    }
    if (addonYandexVideoshotCreation) {
      items.push({
        ok: true,
        label: "Услуга",
        value: "Создание видеошота Яндекс",
        step: 5,
      })
    }
    if (addonSpotifyVideoshot) {
      items.push({ ok: true, label: "Услуга", value: "Spotify видеошот", step: 5 })
    }
    if (paymentTotal !== null) {
      items.push({
        ok: true,
        label: "К оплате",
        value: `${paymentTotal.toLocaleString("ru-RU")} ₽`,
        step: 5,
      })
    }

    return items
  }, [
    artistName,
    title,
    releaseDate,
    dateError,
    releaseDateOccupied,
    kind,
    release?.coverPath,
    coverPreview,
    upc,
    streamingScope,
    tracks,
    requestAiCover,
    aiCoverComment,
    coverCreatedWithAi,
    showShortDateRisk,
    acceptShortReleaseDate,
    selectedReleaseTier,
    dateRetained,
    dateRub,
    addonVerticalVideo,
    addonVerticalVideoCount,
    addonVerticalVideoComment,
    addonAiMastering,
    addonAiMasteringCount,
    addonYandexVideoshot,
    addonYandexVideoshotFileUrl,
    addonYandexVideoshotCreation,
    addonSpotifyVideoshot,
    paymentTotal,
  ])

  const issueSteps = useMemo(() => {
    const steps = new Set<number>()
    for (const c of reviewChecks) {
      if (!c.ok) steps.add(c.step)
    }
    return steps
  }, [reviewChecks])

  return { validateStep1, validateStep2, validateStep3, validateStep4, validateStep5, reviewChecks, issueSteps }
}
