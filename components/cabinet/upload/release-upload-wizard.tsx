"use client"

import { useCabinetSession } from "@/lib/cabinet/hooks/use-cabinet-session"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { MAX_RELEASE_WAV_MIB, RELEASE_WAV_LIMIT_BYTES } from "@/lib/cabinet-wav-upload-limits"
import Link from "next/link"
import Image from "next/image"
import { format, isSameDay, startOfMonth } from "date-fns"
import { ru } from "date-fns/locale"
import { ArrowLeft, CalendarIcon, Check, ChevronLeft, CreditCard, Save, Upload, AlertCircle, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Calendar } from "@/components/ui/calendar"
import { getReleaseCalendarView } from "@/lib/cabinet/release-calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { normalizeArtistForPolicy } from "@/lib/artist-name-normalize"
import {
  isReleaseDateWeekend,
  parseLocalDateFromYyyyMmDd,
  RELEASE_DATE_OCCUPIED_MESSAGE,
  isReleaseDateOccupyingStatus,
  toReleaseDateYyyyMmDd,
} from "@/lib/release-date-validation"
import {
  getReleaseDateCalendarTier,
  getReleaseDateTier,
  isReleaseDateSelectable,
  isShortReleaseDate,
  RELEASE_DATE_TIER_LABEL,
  RELEASE_DATE_TIER_PRICE_RUB,
} from "@/lib/release-date-tiers"
import {
  COVER_HEIC_ERROR,
  COVER_REQUIRED_PX,
  formatCabinetUploadFailure,
  isHeicCoverFile,
  isLikelyCoverImage,
  isLikelyWavFile,
  parseCabinetApiJson,
  validateCoverFileClient,
} from "@/lib/cabinet-upload-client"
import { CabinetUploadAdditionalServicesSection } from "@/components/cabinet-upload-additional-services-section"
import { quoteRelease, releaseDateError, type ReleasePricingContext } from "@/lib/release-pricing"
import { calculateUploadAddonBundleAmount } from "@/lib/upload-addon-pricing"
import { formatMoscowDateString } from "@/lib/moscow-time"
import { CabinetUploadAiCoverInfoDialog } from "@/components/cabinet-upload-ai-cover-info-dialog"
import type { Release, ReleaseKind } from "@/lib/releases"
import {
  COVER_AI_LEVEL_LABELS,
  COVER_AI_LEVELS,
  type CoverAiLevel,
} from "@/lib/cover-ai-level"
import type { Track } from "@/lib/tracks"
import {
  normalizeStreamingScope,
  type TrackStreamingScope,
} from "@/lib/track-constants"
import { StreamingServicesField } from "@/components/streaming-services-field"
import { revealWizardFieldWhenReady, wizardFieldId } from "@/lib/cabinet-wizard-field-focus"
import { ReleaseUploadStepper, WIZARD_STEP_COUNT } from "./release-upload-stepper"
import { TrackMetadataFields, type TrackDraftPatch } from "./track-metadata-fields"
import {
  AlbumSharedAiLabelingFields,
  AlbumSharedMetadataFields,
} from "./album-shared-fields"
import type { TrackAiLabeling } from "@/lib/track-ai-labeling"
import { ModerationNoteAside } from "@/components/cabinet/releases/release-detail-panels"
import { shouldShowModerationNoteToArtist } from "@/lib/moderation-note-history"
import {
  TrackAiLabelingFields,
} from "./track-ai-labeling-fields"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { CabinetUploadProfileGateBanner } from "@/components/cabinet-upload-profile-gate-banner"
import { uploadReleaseTrackAudio } from "@/lib/cabinet-release-audio-upload"
import {
  clearReleaseHandoff,
  readReleaseHandoff,
  saveReleaseHandoff,
  type ReleaseHandoff,
} from "@/lib/public-tools/release-handoff"
import { useCabinetReleases } from "@/lib/cabinet/hooks/use-cabinet-releases"
import { useCabinetSubscription } from "@/components/cabinet/subscription/cabinet-subscription-provider"
import {
  isUploadSubscriptionPaywallReason,
  UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED,
} from "@/lib/cabinet-upload-subscription-client"
import { checkWavFileIsStereo } from "@/lib/wav-parse-stereo"
import { ReleaseFilesStep, type AudioUploadItem } from "./release-files-step"
import { ReleaseTrackLimitNotice, type ReleaseTrackLimitNoticeProps } from "./release-track-limit-notice"
import { useReleaseValidation, type StepIssue } from "./use-release-validation"

type SubmitResponse = {
  error?: string
  code?: string
  upgradePlan?: string
  multipleArtistSlots?: boolean
  amountRub?: number
  requiresPayment?: boolean
  paid?: boolean
  release?: Release
}

type WizardProps = {
  releaseId?: string
  initialPrices?: ReleasePricingContext["prices"]
}

function TrackAccordionTrigger({ index, title, album }: { index: number; title: string; album: boolean }) {
  return (
    <AccordionTrigger className="min-w-0 max-w-full items-center py-4 hover:no-underline">
      <span className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">
          {index + 1}
        </span>
        <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">
          {album ? `Трек ${index + 1}: ${title || "без названия"}` : title || `Трек ${index + 1}`}
        </span>
      </span>
    </AccordionTrigger>
  )
}

export function ReleaseUploadWizard(props: WizardProps) {
  return <ReleaseUploadForm key={props.releaseId ?? "new"} {...props} />
}

function ReleaseUploadForm({ releaseId: initialReleaseId, initialPrices }: WizardProps) {
  const router = useRouter()
  const { handleUploadBlock } = useCabinetSubscription()
  const searchParams = useSearchParams()
  const stepFromUrl = Number(searchParams.get("step") ?? "1")
  const [releaseId, setReleaseId] = useState<string | undefined>(initialReleaseId)
  const [release, setRelease] = useState<Release | null>(null)
  const [tracks, setTracks] = useState<Track[]>([])
  const [step, setStep] = useState(Math.min(WIZARD_STEP_COUNT, Math.max(1, stepFromUrl)))
  const [maxStep, setMaxStep] = useState(step)
  const [loading, setLoading] = useState(Boolean(initialReleaseId))
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [trackLimit, setTrackLimit] = useState<ReleaseTrackLimitNoticeProps | null>(null)
  const { user } = useCabinetSession()
  const profileCompleteForUpload = user?.profileCompleteForUpload === true
  const [uploadQueue, setUploadQueue] = useState<AudioUploadItem[]>([])

  const [kind, setKind] = useState<ReleaseKind>("single")
  const [title, setTitle] = useState("")
  const [artistName, setArtistName] = useState("")
  const [nameIssue, setNameIssue] = useState<StepIssue | null>(null)
  const titleError = !title.trim() && nameIssue?.fieldId === "release-title" ? nameIssue.message : undefined
  const artistError = !artistName.trim() && nameIssue?.fieldId === "release-artist" ? nameIssue.message : undefined
  const [releaseDate, setReleaseDate] = useState<Date | undefined>()
  const [datePopoverOpen, setDatePopoverOpen] = useState(false)
  const [upc, setUpc] = useState("")
  const [streamingScope, setStreamingScope] = useState<TrackStreamingScope>("all")
  const [coverPreview, setCoverPreview] = useState<string | null>(null)
  const [consentOffer, setConsentOffer] = useState(false)
  const [savedPricing, setPricing] = useState<ReleasePricingContext | null>(null)
  const pricing = savedPricing ?? (initialPrices
    ? { prices: initialPrices, coverage: null, today: formatMoscowDateString(new Date()) }
    : null)
  const [offer, setOffer] = useState<{ hash: string; revision: string; loadedOn: string } | null>(null)
  const [offerAttempt, setOfferAttempt] = useState(0)
  const [pricingError, setPricingError] = useState<string | null>(null)
  const [offerError, setOfferError] = useState<string | null>(null)
  const submitInProgress = useRef(false)
  /** Подтверждение совпадения текста песни - по trackId. */
  const [requestAiCover, setRequestAiCover] = useState(false)
  const [aiCoverComment, setAiCoverComment] = useState("")
  const [aiCoverInfoOpen, setAiCoverInfoOpen] = useState(false)
  const [coverCreatedWithAi, setCoverCreatedWithAi] = useState<CoverAiLevel | null>(null)
  const [acceptShortReleaseDate, setAcceptShortReleaseDate] = useState(false)

  const { releases: existingReleases, reload: reloadReleases } = useCabinetReleases("index")

  const occupiedReleaseDates = useMemo(() => {
    const set = new Set<string>()
    const artistNorm = normalizeArtistForPolicy(artistName)
    if (!artistNorm) return set
    for (const r of existingReleases) {
      if (releaseId && r.id === releaseId) continue
      if (normalizeArtistForPolicy(r.artist) !== artistNorm) continue
      const raw = r.releaseStatus
      const occupies =
        (raw ? isReleaseDateOccupyingStatus(raw) : false) ||
        r.status.includes("модерац") ||
        r.status === "Выпущен" ||
        r.status.includes("площадк") ||
        r.status === "Отозван" ||
        r.status === "Отложен"
      if (!occupies) continue
      const ymd = toReleaseDateYyyyMmDd(r.releaseDate)
      if (ymd) set.add(ymd)
    }
    return set
  }, [existingReleases, releaseId, artistName])

  const releaseDateOccupied = Boolean(
    releaseDate && occupiedReleaseDates.has(format(releaseDate, "yyyy-MM-dd"))
  )
  const [addonVerticalVideo, setAddonVerticalVideo] = useState(false)
  const [addonVerticalVideoCount, setAddonVerticalVideoCount] = useState(1)
  const [addonVerticalVideoComment, setAddonVerticalVideoComment] = useState("")
  const [addonAiMastering, setAddonAiMastering] = useState(false)
  const [addonAiMasteringCount, setAddonAiMasteringCount] = useState(1)
  const [addonYandexVideoshot, setAddonYandexVideoshot] = useState(false)
  const [addonYandexVideoshotFileUrl, setAddonYandexVideoshotFileUrl] = useState("")
  const [addonYandexVideoshotCreation, setAddonYandexVideoshotCreation] = useState(false)
  const [addonSpotifyVideoshot, setAddonSpotifyVideoshot] = useState(false)
  const [addonLyricsSync, setAddonLyricsSync] = useState(false)

  const [metaAccordionOpen, setMetaAccordionOpen] = useState<string[]>([])
  const [albumSharedMetaRevealKey, setAlbumSharedMetaRevealKey] = useState(0)
  const [albumSharedAiRevealKey, setAlbumSharedAiRevealKey] = useState(0)
  const [aiLabelingAccordionOpen, setAiLabelingAccordionOpen] = useState<string[]>([])
  const coverInputRef = useRef<HTMLInputElement>(null)
  const tracksRef = useRef(tracks)
  const streamingScopeRef = useRef(streamingScope)
  const trackSaveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const trackSaveChainsRef = useRef<Record<string, Promise<boolean>>>({})

  useEffect(() => {
    tracksRef.current = tracks
  }, [tracks])

  useEffect(() => {
    streamingScopeRef.current = streamingScope
  }, [streamingScope])

  const today = parseLocalDateFromYyyyMmDd(pricing?.today ?? formatMoscowDateString(new Date()))!

  const isUploadingAudio = uploadQueue.some((item) => item.status === "pending" || item.status === "uploading")
  const formDisabled = saving || submitting || isUploadingAudio || profileCompleteForUpload === false

  const [handoff, setHandoff] = useState<ReleaseHandoff | null>(null)
  const [useCheckedFiles, setUseCheckedFiles] = useState(false)

  useEffect(() => {
    let active = true
    void readReleaseHandoff().then((pending) => {
      if (active && pending && pending.releaseId === initialReleaseId) setHandoff(pending)
    }).catch(() => {
      if (active) toast.error("Не удалось открыть локальную копию. Выберите скачанные файлы вручную.")
    })
    return () => { active = false }
  }, [initialReleaseId])

  function applyCheckedRelease() {
    if (!handoff || releaseId) return
    if (!title && !artistName && !releaseDate && !requestAiCover && handoff.kind) setKind(handoff.kind)
    if (!title && handoff.title) setTitle(handoff.title)
    if (!artistName && handoff.artistName) setArtistName(handoff.artistName)
    if (!coverCreatedWithAi && handoff.coverCreatedWithAi) setCoverCreatedWithAi(handoff.coverCreatedWithAi)
    const date = parseLocalDateFromYyyyMmDd(handoff.releaseDate ?? "")
    if (!releaseDate && date && isReleaseDateSelectable(date, today)) {
      setReleaseDate(date)
    }
    setUseCheckedFiles(true)
    if (!handoff.audio && !handoff.cover && !handoff.track) void dismissHandoff()
  }

  async function dismissHandoff() {
    setHandoff(null)
    await clearReleaseHandoff().catch(() => toast.error("Не удалось удалить локальную копию"))
  }

  // После перехода с /upload на /upload/[id] мастер монтируется заново.
  // Остаток переноса доступен только в созданном здесь черновике.
  async function bindCheckedAudio(id: string) {
    if (!handoff) return
    if (!useCheckedFiles || (!handoff.audio && !handoff.track)) return dismissHandoff()
    const pending = { audio: handoff.audio, track: handoff.track, releaseId: id }
    try {
      await saveReleaseHandoff(pending)
      setHandoff(pending)
    } catch {
      await dismissHandoff()
      toast.error("Не удалось перенести трек. Выберите скачанный WAV на следующем шаге.")
    }
  }

  const trackIdsKey = tracks.map((t) => t.id).join(",")

  useEffect(() => {
    if (step !== 3) return
    const ids = trackIdsKey ? trackIdsKey.split(",") : []
    setMetaAccordionOpen((prev) => {
      const idSet = new Set(ids)
      const kept = prev.filter((id) => idSet.has(id))
      if (kept.length > 0) return kept
      return ids[0] ? [ids[0]] : []
    })
  }, [step, trackIdsKey])

  useEffect(() => {
    if (step !== 4) return
    const ids = trackIdsKey ? trackIdsKey.split(",") : []
    setAiLabelingAccordionOpen((prev) => {
      const idSet = new Set(ids)
      const kept = prev.filter((id) => idSet.has(id))
      if (kept.length > 0) return kept
      return ids[0] ? [ids[0]] : []
    })
  }, [step, trackIdsKey])

  useEffect(() => {
    if (user?.canUploadRelease !== false) return
    const reason = user.uploadBlockReason?.trim() || UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED
    handleUploadBlock(reason)
    router.replace(
      isUploadSubscriptionPaywallReason(reason)
        ? "/cabinet/subscription"
        : "/cabinet/settings?tab=profile"
    )
  }, [initialReleaseId, user?.canUploadRelease, user?.uploadBlockReason, router, handleUploadBlock])

  useEffect(() => {
    if (!isUploadingAudio) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", handler)
    return () => window.removeEventListener("beforeunload", handler)
  }, [isUploadingAudio])

  const syncFromRelease = useCallback((r: Release, t: Track[]) => {
    setRelease(r)
    setTracks(t)
    setKind(r.kind)
    setTitle(r.title)
    setArtistName(r.artistName)
    setUpc(r.upc ?? "")
    setStreamingScope(normalizeStreamingScope(t[0]?.streamingScope))
    setReleaseDate(parseLocalDateFromYyyyMmDd(r.releaseDate?.slice(0, 10) ?? "") ?? undefined)
    setRequestAiCover(r.requestAiCover)
    setCoverCreatedWithAi(r.coverCreatedWithAi ?? null)
    setAcceptShortReleaseDate(r.acceptShortReleaseDate === true)
    const a = r.addons
    setAiCoverComment(a?.trackCover?.comment ?? "")
    setAddonVerticalVideo(Boolean(a?.verticalVideo?.enabled))
    setAddonVerticalVideoCount(Number(a?.verticalVideo?.videosCount ?? 1))
    setAddonVerticalVideoComment(a?.verticalVideo?.comment ?? "")
    setAddonAiMastering(Boolean(a?.aiMastering?.enabled))
    setAddonAiMasteringCount(Number(a?.aiMastering?.tracksCount ?? 1))
    setAddonYandexVideoshot(Boolean(a?.yandexVideoshot?.enabled))
    setAddonYandexVideoshotFileUrl(a?.yandexVideoshot?.fileUrl ?? "")
    setAddonYandexVideoshotCreation(Boolean(a?.yandexVideoshotCreation?.enabled))
    setAddonSpotifyVideoshot(Boolean(a?.spotifyVideoshot?.enabled))
    setAddonLyricsSync(Boolean(a?.lyricsSync?.enabled))
    if (r.coverPath && r.id) {
      setCoverPreview(`/api/cabinet/releases/${r.id}/cover?t=${Date.now()}`)
    }
    setMaxStep((prev) => Math.max(prev, r.wizardStep))
  }, [])

  const loadRelease = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/cabinet/releases/${id}?pricing=1`, { credentials: "include", cache: "no-store" })
      const data = await parseCabinetApiJson<{
        release?: Release; tracks?: Track[]; pricing?: ReleasePricingContext | null; pricingError?: string
      }>(res)
      if (!res.ok || data.release?.id !== id) {
        toast.error(data.error ?? "Релиз не найден")
        router.push("/cabinet/upload")
        return
      }
      const context = data.pricing && parseLocalDateFromYyyyMmDd(data.pricing.today) ? data.pricing : null
      setPricing(context)
      setPricingError(context ? null : data.pricingError ?? "Стоимость услуг пока недоступна.")
      syncFromRelease(data.release, data.tracks ?? [])
    } catch {
      toast.error("Не удалось загрузить релиз и стоимость услуг. Попробуйте снова.")
      router.push("/cabinet/distribution/music")
    } finally {
      setLoading(false)
    }
  }, [router, syncFromRelease])

  useEffect(() => {
    if (initialReleaseId) {
      setReleaseId(initialReleaseId)
      void loadRelease(initialReleaseId)
    }
  }, [initialReleaseId, loadRelease])

  useEffect(() => {
    if (initialReleaseId) return
    const fromUrl = searchParams.get("artist")?.trim()
    if (!fromUrl) return
    setArtistName((prev) => (prev.trim() ? prev : fromUrl))
  }, [initialReleaseId, searchParams])

  useEffect(() => {
    if (initialReleaseId) return
    const raw = searchParams.get("date")?.trim()
    const parsed = parseLocalDateFromYyyyMmDd(raw ?? "")
    if (!parsed) return
    const moscowToday = parseLocalDateFromYyyyMmDd(formatMoscowDateString(new Date()))!
    if (isReleaseDateWeekend(parsed) || !isReleaseDateSelectable(parsed, moscowToday)) {
      toast.error(
        isReleaseDateWeekend(parsed)
          ? "Дата публикации не может приходиться на выходной"
          : "Эта дата недоступна для релиза - выберите более поздний будний день"
      )
      return
    }
    setReleaseDate((prev) => prev ?? parsed)
  }, [initialReleaseId, searchParams])

  useEffect(() => {
    setConsentOffer(false)
    setOffer(null)
    setOfferError(null)
    if (step !== WIZARD_STEP_COUNT) setTrackLimit(null)
    if (step !== WIZARD_STEP_COUNT || !releaseId || loading || release?.id !== releaseId) return
    const controller = new AbortController()
    void (async () => {
      try {
        const loadedOn = formatMoscowDateString(new Date())
        const res = await fetch(`/api/cabinet/releases/${releaseId}/submit`, {
          credentials: "include", cache: "no-store", signal: controller.signal,
        })
        const data = await parseCabinetApiJson<{ hash?: string; revision?: string; pricing?: ReleasePricingContext }>(res)
        if (controller.signal.aborted) return
        if (!res.ok || !data.hash || !data.revision || !data.pricing || !parseLocalDateFromYyyyMmDd(data.pricing.today)) {
          setOfferError(data.error ?? "Не удалось проверить стоимость и редакцию оферты.")
          return
        }
        setPricing(data.pricing)
        setPricingError(null)
        setOffer({ hash: data.hash, revision: data.revision, loadedOn })
      } catch {
        if (!controller.signal.aborted) setOfferError("Не удалось проверить стоимость и редакцию оферты.")
      }
    })()
    return () => controller.abort()
  }, [releaseId, release?.id, loading, step, offerAttempt])

  const refreshOffer = () => {
    setConsentOffer(false)
    setOffer(null)
    setOfferAttempt((n) => n + 1)
  }

  useEffect(() => {
    const s = Math.min(WIZARD_STEP_COUNT, Math.max(1, stepFromUrl))
    setStep(s)
    setDatePopoverOpen(false)
    setMaxStep((prev) => Math.max(prev, s))
  }, [stepFromUrl])

  const goToStep = (next: number) => {
    if (isUploadingAudio) {
      toast.error("Дождитесь завершения загрузки аудио")
      return
    }
    const clamped = Math.min(WIZARD_STEP_COUNT, Math.max(1, next))
    setStep(clamped)
    setMaxStep((prev) => Math.max(prev, clamped))
    const base = releaseId ? `/cabinet/upload/${releaseId}` : "/cabinet/upload"
    router.replace(`${base}?step=${clamped}`, { scroll: false })
  }

  const pricingPayload = {
    releaseDate: releaseDate ? format(releaseDate, "yyyy-MM-dd") : null,
    requestAiCover,
    addons: {
      trackCover: requestAiCover
        ? {
            enabled: true,
            comment: aiCoverComment.trim() || undefined,
            trackTitle: title.trim() || undefined,
          }
        : undefined,
      verticalVideo: addonVerticalVideo
        ? {
            enabled: true,
            videosCount: addonVerticalVideoCount,
            comment: addonVerticalVideoComment.trim() || undefined,
            trackTitle: title.trim() || undefined,
          }
        : undefined,
      aiMastering: addonAiMastering
        ? { enabled: true, tracksCount: addonAiMasteringCount }
        : undefined,
      yandexVideoshot: addonYandexVideoshot
        ? {
            enabled: true,
            fileUrl: addonYandexVideoshotFileUrl.trim() || undefined,
            trackTitle: title.trim() || undefined,
          }
        : undefined,
      yandexVideoshotCreation: addonYandexVideoshotCreation ? { enabled: true } : undefined,
      spotifyVideoshot: addonSpotifyVideoshot ? { enabled: true } : undefined,
      lyricsSync: addonLyricsSync
        ? { enabled: true, tracksCount: Math.max(1, tracks.length || 1) }
        : undefined,
    },
  }
  const quote = quoteRelease(pricingPayload, pricing)
  const selectedReleaseTier = releaseDate && !quote.dateRetained ? getReleaseDateTier(releaseDate, today) : null
  const showShortDateRisk = Boolean(releaseDate && !quote.dateRetained && isShortReleaseDate(releaseDate, today))
  const dateError = releaseDate && !(showShortDateRisk && !acceptShortReleaseDate)
    ? releaseDateError(pricingPayload.releaseDate, today, quote.dateRetained, acceptShortReleaseDate)
    : null
  const paymentTotal = !pricingError && quote.valid && (step !== WIZARD_STEP_COUNT || offer) ? quote.amountRub : null
  const isAgreedDate = (date: Date) => date >= today && pricing?.coverage?.date === format(date, "yyyy-MM-dd")
  const calendarTier = (date: Date) => isAgreedDate(date) ? null : getReleaseDateCalendarTier(date, today)
  const calendarPrice = (tier: keyof typeof RELEASE_DATE_TIER_PRICE_RUB) =>
    Math.max(0, RELEASE_DATE_TIER_PRICE_RUB[tier] - (pricing?.coverage?.dateRub ?? 0))
  const coverPriceLabel = !pricing || pricingError ? "Стоимость уточняется" : pricing.coverage?.items.some((item) => item.type === "track_cover")
    ? "Уже оплачено"
    : `${calculateUploadAddonBundleAmount([{ type: "track_cover", quantity: 1 }], pricing?.prices).totalRub} руб. / шт.`

  const buildReleasePatch = () => ({
    ...pricingPayload,
    kind,
    title,
    artistName,
    upc: upc || null,
    wizardStep: step,
    coverCreatedWithAi,
    acceptShortReleaseDate: (showShortDateRisk || quote.dateRetained) && acceptShortReleaseDate,
  })

  const buildTrackMetadataPatch = (track: Track): TrackDraftPatch => ({
    trackName: track.trackName,
    trackVersion: track.trackVersion,
    genre: track.genre,
    mood: track.mood,
    shortDescription: track.shortDescription,
    lyricsText: track.lyricsText,
    lyricsLanguage: track.lyricsLanguage,
    lyricsMatchConfirmed: track.lyricsMatchConfirmed === true,
    lyricsAuthor: track.lyricsAuthor,
    musicAuthor: track.musicAuthor,
    musicRights: track.musicRights,
    musicAiService: track.musicAiService,
    lyricsRights: track.lyricsRights,
    performanceRights: track.performanceRights,
    isInstrumental: track.isInstrumental,
    hasExplicitLanguage: track.hasExplicitLanguage,
    backingAuthor: track.backingAuthor,
    isrc: track.isrc,
    transferFromOtherDistributor: track.transferFromOtherDistributor,
    previousDistributor: track.previousDistributor,
    originalReleaseDate: track.originalReleaseDate,
    aiLabeling: track.aiLabeling ?? null,
    streamingScope: streamingScopeRef.current,
    tiktokSoundStartSec: track.tiktokSoundStartSec ?? 0,
  })

  const persistTrackMetadata = (trackId: string): Promise<boolean> => {
    if (!releaseId) return Promise.resolve(false)

    const prev = trackSaveChainsRef.current[trackId] ?? Promise.resolve(true)
    const next = prev
      .catch(() => true)
      .then(async () => {
        const track = tracksRef.current.find((t) => t.id === trackId)
        if (!track || !releaseId) return false
        const res = await fetch(`/api/cabinet/releases/${releaseId}/tracks/${trackId}`, {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...buildTrackMetadataPatch(track), expectedReleaseUpdatedAt: release?.updatedAt }),
        })
        return res.ok
      })
      .catch(() => false)

    trackSaveChainsRef.current[trackId] = next
    return next
  }

  /** Сбрасывает отложенные автосохранения и пишет актуальные метаданные всех треков. */
  const flushTrackMetadataSaves = async (): Promise<boolean> => {
    for (const timer of Object.values(trackSaveTimersRef.current)) {
      clearTimeout(timer)
    }
    trackSaveTimersRef.current = {}
    const list = tracksRef.current
    if (!releaseId || list.length === 0) return true
    const results = await Promise.all(list.map((track) => persistTrackMetadata(track.id)))
    return results.every(Boolean)
  }

  const saveDraft = async (silent = false): Promise<Release | null> => {
    let id = releaseId
    if (!id) {
      if (!requestAiCover) {
        if (!silent) toast.error("Сначала загрузите обложку - черновик создастся автоматически")
        return null
      }
      setSaving(true)
      try {
        const createdId = await createDraftWithoutCover()
        if (!createdId) return null
        id = createdId
      } finally {
        setSaving(false)
      }
    }
    setSaving(true)
    try {
      const tracksOk = await flushTrackMetadataSaves()
      if (!tracksOk) {
        toast.error("Не удалось сохранить данные треков")
        return null
      }

      const res = await fetch(`/api/cabinet/releases/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...buildReleasePatch(), expectedUpdatedAt: release?.id === id ? release.updatedAt : undefined }),
      })
      const data = await parseCabinetApiJson<{ release?: Release }>(res)
      if (!res.ok || !data.release) {
        toast.error(data.error ?? "Не удалось сохранить")
        return null
      }
      setRelease(data.release)
      if (!silent) {
        toast.success("Черновик сохранён")
        if (releaseId) void reloadReleases()
      }
      return data.release
    } catch {
      toast.error("Не удалось сохранить черновик. Проверьте соединение и повторите попытку.")
      return null
    } finally {
      setSaving(false)
    }
  }

  const handleCoverFile = async (file: File) => {
    if (profileCompleteForUpload === false) {
      toast.error("Заполните обязательные поля в профиле")
      return
    }
    if (isHeicCoverFile(file)) {
      toast.error(COVER_HEIC_ERROR)
      return
    }
    if (!isLikelyCoverImage(file)) {
      toast.error("Обложка должна быть JPEG или PNG")
      return
    }
    const clientErr = await validateCoverFileClient(file)
    if (clientErr) {
      toast.error(clientErr)
      return
    }

    const preview = URL.createObjectURL(file)
    setCoverPreview(preview)

    const fd = new FormData()
    fd.append("kind", kind)
    fd.append("title", title)
    fd.append("artistName", artistName)
    if (releaseDate) fd.append("releaseDate", format(releaseDate, "yyyy-MM-dd"))
    if (upc) fd.append("upc", upc)
    if (requestAiCover) fd.append("requestAiCover", "true")
    if (coverCreatedWithAi) fd.append("coverCreatedWithAi", coverCreatedWithAi)
    if (acceptShortReleaseDate) fd.append("acceptShortReleaseDate", "true")
    // Явное имя файла - некоторые окружения иначе отдают cover без filename в multipart.
    fd.append("cover", file, file.name || "cover.jpg")

    setSaving(true)
    try {
      const url = releaseId
        ? `/api/cabinet/releases/${releaseId}/cover`
        : "/api/cabinet/releases"
      const res = await fetch(url, { method: "POST", credentials: "include", body: fd })
      const data = await parseCabinetApiJson<{ release?: Release }>(res)
      if (!res.ok || !data.release) {
        if (preview.startsWith("blob:")) URL.revokeObjectURL(preview)
        setCoverPreview(null)
        if (coverInputRef.current) coverInputRef.current.value = ""
        toast.error(formatCabinetUploadFailure(data.error, "Не удалось загрузить обложку", "cover"))
        return
      }
      if (!releaseId) {
        await bindCheckedAudio(data.release.id)
        setReleaseId(data.release.id)
        router.replace(`/cabinet/upload/${data.release.id}?step=${step}`)
      }
      setRelease(data.release)
      toast.success("Обложка сохранена, черновик создан")
    } finally {
      setSaving(false)
    }
  }

  const handleClearCover = async () => {
    if (formDisabled || !coverPreview) return

    if (coverPreview.startsWith("blob:")) {
      URL.revokeObjectURL(coverPreview)
    }
    setCoverPreview(null)

    if (!releaseId || !release?.coverPath) {
      if (coverInputRef.current) coverInputRef.current.value = ""
      return
    }

    setSaving(true)
    try {
      const res = await fetch(`/api/cabinet/releases/${releaseId}/cover`, {
        method: "DELETE",
        credentials: "include",
      })
      const data = await parseCabinetApiJson<{ release?: Release }>(res)
      if (!res.ok || !data.release) {
        toast.error(data.error ?? "Не удалось удалить обложку")
        setCoverPreview(`/api/cabinet/releases/${releaseId}/cover?t=${Date.now()}`)
        return
      }
      setRelease(data.release)
      if (coverInputRef.current) coverInputRef.current.value = ""
      toast.success("Обложка удалена")
    } finally {
      setSaving(false)
    }
  }

  const createDraftWithoutCover = async (): Promise<string | null> => {
    if (profileCompleteForUpload === false) {
      toast.error("Заполните обязательные поля в профиле")
      return null
    }
    const fd = new FormData()
    fd.append("kind", kind)
    fd.append("title", title)
    fd.append("artistName", artistName)
    if (releaseDate) fd.append("releaseDate", format(releaseDate, "yyyy-MM-dd"))
    if (upc) fd.append("upc", upc)
    fd.append("requestAiCover", "true")
    if (coverCreatedWithAi) fd.append("coverCreatedWithAi", coverCreatedWithAi)
    if (acceptShortReleaseDate) fd.append("acceptShortReleaseDate", "true")

    const res = await fetch("/api/cabinet/releases", {
      method: "POST",
      credentials: "include",
      body: fd,
    })
    const data = await parseCabinetApiJson<{ release?: Release }>(res)
    if (!res.ok || !data.release) {
      toast.error(data.error ?? "Не удалось создать черновик")
      return null
    }
    await bindCheckedAudio(data.release.id)
    setReleaseId(data.release.id)
    setRelease(data.release)
    setRequestAiCover(true)
    router.replace(`/cabinet/upload/${data.release.id}?step=${step}`)
    return data.release.id
  }

  const handleAudioFiles = async (fileList: FileList | File[], fromCheck = false) => {
    if (!releaseId) {
      toast.error(
        requestAiCover
          ? "Сначала нажмите 'Далее' на шаге 'Основное', чтобы создать черновик"
          : "Сначала заполните основную информацию и загрузите обложку"
      )
      return
    }
    if (profileCompleteForUpload === false) {
      toast.error("Заполните обязательные поля в профиле")
      return
    }

    const wavFiles = Array.from(fileList).filter((f) => isLikelyWavFile(f))
    if (wavFiles.length === 0) {
      toast.error("Выберите файлы в формате WAV")
      return
    }

    if (kind === "single") {
      if (tracks.length >= 1) {
        toast.error("Сингл может содержать только один трек")
        return
      }
      if (wavFiles.length > 1) {
        toast.error("Для сингла можно загрузить только один файл")
        return
      }
    }

    for (const file of wavFiles) {
      if (file.size >= RELEASE_WAV_LIMIT_BYTES) {
        toast.error(`"${file.name}": размер файла должен быть меньше ${MAX_RELEASE_WAV_MIB} МиБ`)
        return
      }
    }

    const queueItems: AudioUploadItem[] = wavFiles.map((file) => ({
      id: crypto.randomUUID(),
      fileName: file.name.replace(/\.[^.]+$/, "").trim() || file.name,
      progress: 0,
      status: "pending" as const,
    }))
    setUploadQueue((prev) => [...prev, ...queueItems])

    let latestTracks = tracks

    let successCount = 0
    for (let i = 0; i < wavFiles.length; i++) {
      const file = wavFiles[i]
      const queueId = queueItems[i].id

      setUploadQueue((prev) =>
        prev.map((item) =>
          item.id === queueId ? { ...item, status: "uploading", progress: 0 } : item
        )
      )

      try {
        const wavError = await checkWavFileIsStereo(file)
        if (wavError) throw new Error(wavError)
        const data = await uploadReleaseTrackAudio(releaseId, file, (percent) => {
          setUploadQueue((prev) =>
            prev.map((item) => (item.id === queueId ? { ...item, progress: percent } : item))
          )
        })
        if (data.tracks) {
          latestTracks = data.tracks.map((track) => ({
            ...track,
            streamingScope: streamingScopeRef.current,
          }))
          tracksRef.current = latestTracks
          setTracks(latestTracks)
        } else if (data.track) {
          latestTracks = [
            ...latestTracks,
            { ...data.track, streamingScope: streamingScopeRef.current },
          ]
          tracksRef.current = latestTracks
          setTracks(latestTracks)
        }
        setUploadQueue((prev) =>
          prev.map((item) =>
            item.id === queueId ? { ...item, status: "done", progress: 100 } : item
          )
        )
        successCount += 1
      } catch (err) {
        const message = err instanceof Error ? err.message : "Не удалось загрузить аудио"
        setUploadQueue((prev) =>
          prev.map((item) =>
            item.id === queueId ? { ...item, status: "error", error: message } : item
          )
        )
        toast.error(message)
      }
    }

    const uploadedCount = successCount
    if (uploadedCount > 0) {
      if (handoff?.releaseId === releaseId && tracks.length === 0) {
        if (fromCheck && handoff.track && latestTracks.length === 1) {
          const added = latestTracks[0]
          // Не импортируем id, пути, привязку к релизу и служебные поля.
          const metadata = buildTrackMetadataPatch({ ...added, ...handoff.track })
          tracksRef.current = [{ ...added, ...metadata }]
          setTracks(tracksRef.current)
        }
        void dismissHandoff()
      }
      toast.success(uploadedCount === 1 ? "Аудио загружено" : `Загружено файлов: ${uploadedCount}`)
      void flushTrackMetadataSaves().then((ok) => {
        if (!ok) toast.error("Проверьте данные трека и сохраните черновик ещё раз")
      }).catch(() => toast.error("Не удалось сохранить данные трека"))
    }
  }

  const updateTrackLocal = (trackId: string, patch: TrackDraftPatch) => {
    setTracks((prev) =>
      prev.map((t) => (t.id === trackId ? { ...t, ...patch } : t))
    )
    if (!releaseId) return

    // Debounce + полный снимок трека: иначе параллельные PATCH по одному полю затирают друг друга.
    if (trackSaveTimersRef.current[trackId]) {
      clearTimeout(trackSaveTimersRef.current[trackId])
    }
    trackSaveTimersRef.current[trackId] = setTimeout(() => {
      void persistTrackMetadata(trackId).then((ok) => {
        if (!ok) toast.error("Не удалось сохранить поля трека")
      })
    }, 450)
  }

  const applyPatchToAllTracks = (patch: TrackDraftPatch) => {
    setTracks((prev) => {
      const next = prev.map((t) => ({ ...t, ...patch }))
      tracksRef.current = next
      return next
    })
    if (!releaseId) return
    for (const timer of Object.values(trackSaveTimersRef.current)) {
      clearTimeout(timer)
    }
    trackSaveTimersRef.current = {}
    void flushTrackMetadataSaves().then((ok) => {
      if (!ok) toast.error("Не удалось сохранить общие поля альбома")
    })
  }

  const applyAiLabelingToAllTracks = (aiLabeling: TrackAiLabeling) => {
    applyPatchToAllTracks({ aiLabeling })
  }

  const showAlbumSharedFields = kind === "album" && tracks.length > 1

  const applyStreamingScope = (value: TrackStreamingScope) => {
    setStreamingScope(value)
    streamingScopeRef.current = value
    setTracks((prev) => {
      const next = prev.map((t) => ({ ...t, streamingScope: value }))
      tracksRef.current = next
      return next
    })
    if (!releaseId || tracksRef.current.length === 0) return
    for (const timer of Object.values(trackSaveTimersRef.current)) {
      clearTimeout(timer)
    }
    trackSaveTimersRef.current = {}
    void flushTrackMetadataSaves().then((ok) => {
      if (!ok) toast.error("Не удалось сохранить стриминг-сервисы")
    })
  }

  const deleteTrack = async (trackId: string) => {
    if (!releaseId) {
      toast.error("Сначала создайте черновик релиза")
      return
    }
    if (formDisabled) return

    if (trackSaveTimersRef.current[trackId]) {
      clearTimeout(trackSaveTimersRef.current[trackId])
      delete trackSaveTimersRef.current[trackId]
    }

    const prevTracks = tracksRef.current
    const nextTracks = prevTracks.filter((t) => t.id !== trackId)
    tracksRef.current = nextTracks
    setTracks(nextTracks)

    try {
      const res = await fetch(`/api/cabinet/releases/${releaseId}/tracks/${trackId}`, {
        method: "DELETE",
        credentials: "include",
      })
      const data = await parseCabinetApiJson<{ error?: string }>(res)
      if (!res.ok) {
        tracksRef.current = prevTracks
        setTracks(prevTracks)
        toast.error(data.error ?? "Не удалось удалить аудиофайл")
        return
      }
      toast.success("Аудиофайл удалён")
    } catch {
      tracksRef.current = prevTracks
      setTracks(prevTracks)
      toast.error("Не удалось удалить аудиофайл")
    }
  }

  const persistTrackOrder = async (next: Track[]) => {
    setTracks(next)
    if (!releaseId) return
    const res = await fetch(`/api/cabinet/releases/${releaseId}/tracks/reorder`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackIds: next.map((t) => t.id) }),
    })
    if (!res.ok) {
      toast.error("Не удалось сохранить порядок треков")
      void loadRelease(releaseId)
    }
  }

  const {
    validateStep1, validateStep2, validateStep3, validateStep4, validateStep5, reviewChecks, issueSteps,
  } = useReleaseValidation({
    title,
    artistName,
    releaseDate,
    releaseDateOccupied,
    selectedReleaseTier,
    dateError,
    dateRetained: quote.dateRetained,
    dateRub: quote.dateRub,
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
  })

  const focusStepIssue = useCallback(
    (issue: StepIssue, options?: { toast?: boolean }) => {
      if (options?.toast !== false) toast.error(issue.message)
      if (issue.fieldId === "release-title" || issue.fieldId === "release-artist") {
        setNameIssue(issue)
      }

      if (issue.trackId && issue.step === 3) {
        setMetaAccordionOpen((prev) =>
          prev.includes(issue.trackId!) ? prev : [...prev, issue.trackId!],
        )
      }
      if (
        issue.step === 3 &&
        typeof issue.fieldId === "string" &&
        issue.fieldId.startsWith("album-shared")
      ) {
        setAlbumSharedMetaRevealKey((k) => k + 1)
      }
      if (issue.trackId && issue.step === 4) {
        setAiLabelingAccordionOpen((prev) =>
          prev.includes(issue.trackId!) ? prev : [...prev, issue.trackId!],
        )
      }
      if (
        issue.step === 4 &&
        typeof issue.fieldId === "string" &&
        issue.fieldId.includes("album-shared-aiLabeling")
      ) {
        setAlbumSharedAiRevealKey((k) => k + 1)
      }

      if (issue.step !== step) {
        goToStep(issue.step)
      }

      if (issue.fieldId) {
        revealWizardFieldWhenReady(issue.fieldId)
      }
    },
    // goToStep is stable enough via closure; step needed for comparison
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [step],
  )

  const handleNext = async () => {
    if (isUploadingAudio) {
      toast.error("Дождитесь завершения загрузки аудио")
      return
    }
    if (step === 1) {
      const err = validateStep1()
      if (err) {
        focusStepIssue(err)
        return
      }
      if (!releaseId) {
        if (!requestAiCover) {
          focusStepIssue({
            message: coverPreview
              ? "Обложка ещё не сохранилась на сервере. Выберите файл снова и дождитесь сообщения 'Обложка сохранена'"
              : "Загрузите обложку для создания черновика",
            fieldId: wizardFieldId("release-cover"),
            step: 1,
          })
          return
        }
        setSaving(true)
        try {
          const createdId = await createDraftWithoutCover()
          if (!createdId) return
        } finally {
          setSaving(false)
        }
      } else {
        if (!(await saveDraft(true))) return
      }
    }
    if (step === 2) {
      const err = validateStep2()
      if (err) {
        focusStepIssue(err)
        return
      }
      if (!(await saveDraft(true))) return
    }
    if (step === 3) {
      const err = validateStep3()
      if (err) {
        focusStepIssue(err)
        return
      }
      if (!(await saveDraft(true))) return
    }
    if (step === 4) {
      const err = validateStep4()
      if (err) {
        focusStepIssue(err)
        return
      }
      if (!(await saveDraft(true))) return
    }
    if (step === 5) {
      const err = validateStep5()
      if (err) {
        focusStepIssue(err)
        return
      }
      if (!(await saveDraft(true))) return
    }
    goToStep(step + 1)
  }

  const showSubmitError = (data: SubmitResponse, fallback: string, servicesPaid = false) => {
    if (data.code === "TRACK_LIMIT_EXCEEDED" && (data.upgradePlan === "medium" || data.upgradePlan === "pro")) {
      setTrackLimit({
        message: data.error || "Превышен лимит треков для артиста",
        upgradePlan: data.upgradePlan,
        multipleArtistSlots: data.multipleArtistSlots !== false,
        servicesPaid,
      })
      return
    }
    toast.error(data.error ?? fallback)
  }

  const handleSubmit = async () => {
    if (submitInProgress.current || formDisabled || step !== WIZARD_STEP_COUNT) return
    if (!offer || offer.loadedOn !== formatMoscowDateString(new Date())) {
      refreshOffer()
      toast.error("Проверьте обновлённую сумму и подтвердите оферту.")
      return
    }
    if (!consentOffer) {
      focusStepIssue({
        message: "Подтвердите согласие с публичной офертой",
        fieldId: wizardFieldId("consent-offer"),
        step: 6,
      })
      return
    }
    const basicsErr = validateStep1()
    if (basicsErr) {
      focusStepIssue(basicsErr)
      return
    }
    const filesErr = validateStep2()
    if (filesErr) {
      focusStepIssue(filesErr)
      return
    }
    const metaErr = validateStep3()
    if (metaErr) {
      focusStepIssue(metaErr)
      return
    }
    const aiErr = validateStep4()
    if (aiErr) {
      focusStepIssue(aiErr)
      return
    }
    const servicesErr = validateStep5()
    if (servicesErr) {
      focusStepIssue(servicesErr)
      return
    }
    if (!releaseId || paymentTotal === null) return
    submitInProgress.current = true
    setTrackLimit(null)
    setSubmitting(true)
    let submitted = false
    try {
      const saved = await saveDraft(true)
      if (!saved) return
      const confirmation = {
        consentOffer,
        offerHash: offer.hash,
        expectedUpdatedAt: saved.updatedAt,
        expectedAmountRub: paymentTotal,
      }
      if (paymentTotal > 0) {
        const prep = await fetch(`/api/cabinet/releases/${releaseId}/submit`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...confirmation, action: "prepare_payment" }),
        })
        const prepData = await parseCabinetApiJson<SubmitResponse>(prep)
        if (!prep.ok) {
          showSubmitError(prepData, "Ошибка подготовки оплаты")
          return
        }
        if (prepData.requiresPayment !== true || prepData.amountRub !== paymentTotal) {
          toast.error("Стоимость изменилась. Обновите страницу и проверьте итог.")
          return
        }
        const payRes = await fetch(`/api/cabinet/releases/${releaseId}/payment/create`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(confirmation),
        })
        const payData = await parseCabinetApiJson<SubmitResponse>(payRes)
        if (!payRes.ok || !payData.paid) {
          showSubmitError(payData, "Не удалось подтвердить оплату. Проверьте баланс и статус заказа.")
          return
        }
      }

      const res = await fetch(`/api/cabinet/releases/${releaseId}/submit`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...confirmation, expectedAmountRub: 0 }),
      })
      const data = await parseCabinetApiJson<SubmitResponse>(res)
      if (!res.ok || data.release?.status !== "on_moderation") {
        showSubmitError(data, "Не удалось отправить", paymentTotal > 0)
        return
      }
      submitted = true
      toast.success("Релиз отправлен на модерацию")
      router.push("/cabinet/distribution/music")
    } catch {
      toast.error("Не удалось подтвердить отправку. Проверьте статус релиза и оплаты перед повтором.")
    } finally {
      if (!submitted) {
        // Списание могло пройти даже при потере ответа. До повторной попытки сверяем оплату с сервером.
        refreshOffer()
        submitInProgress.current = false
        setSubmitting(false)
      }
    }
  }

  const moderationNote = useMemo(() => {
    const status = tracks[0]?.status
    if (!shouldShowModerationNoteToArtist(status)) return null
    for (const track of tracks) {
      const note = track.moderationNote?.trim()
      if (note) return note
    }
    return null
  }, [tracks])

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }

  return (
    <div className="w-full space-y-6 pb-20">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/cabinet/distribution/music" aria-label="К списку релизов">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <h1 className="min-w-0 text-xl font-semibold [overflow-wrap:anywhere]">
          Новый релиз
          {artistName.trim() || title.trim()
            ? ` ${[artistName.trim(), title.trim()].filter(Boolean).join(" - ")}`
            : ""}
        </h1>
      </div>

      {profileCompleteForUpload === false ? <CabinetUploadProfileGateBanner /> : null}
      {pricingError && step !== WIZARD_STEP_COUNT ? (
        <p role="alert" className="text-sm text-destructive">{pricingError}</p>
      ) : null}

      {handoff && !tracks.length && ((!releaseId && step === 1) || (releaseId && handoff.releaseId === releaseId && step === 2)) ? (
        <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
          <p className="font-medium">Из проверки релиза</p>
          <p className="break-all text-muted-foreground">
            {[handoff.title, handoff.cover?.name, handoff.audio?.name, handoff.track?.trackName].filter(Boolean).join(" · ")}
          </p>
          {step === 1 && useCheckedFiles && (
            <p>Проверьте данные. После создания черновика добавьте трек на следующем шаге.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {step === 1 && !useCheckedFiles && (
              <Button type="button" disabled={formDisabled} onClick={applyCheckedRelease}>
                {handoff.title || handoff.artistName || handoff.releaseDate || handoff.coverCreatedWithAi
                  ? "Подставить в пустые поля"
                  : "Использовать в новом релизе"}
              </Button>
            )}
            {step === 1 && useCheckedFiles && handoff.cover && !coverPreview && !requestAiCover && (
              <Button type="button" disabled={formDisabled} onClick={() => void handleCoverFile(handoff.cover!)}>
                Загрузить обложку в новый черновик
              </Button>
            )}
            {step === 2 && handoff.audio && (
              <Button type="button" disabled={formDisabled} onClick={() => void handleAudioFiles([handoff.audio!], true)}>
                {handoff.track ? "Загрузить WAV и данные трека" : "Загрузить проверенный WAV"}
              </Button>
            )}
            {step === 2 && !handoff.audio && handoff.track && (
              <label className="flex flex-col gap-1">
                Загрузить WAV с проверенными данными трека
                <Input type="file" accept=".wav,audio/wav" disabled={formDisabled} onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void handleAudioFiles([file], true)
                  e.target.value = ""
                }} />
              </label>
            )}
            <Button type="button" disabled={saving || isUploadingAudio} variant="outline" onClick={() => void dismissHandoff()}>
              Удалить локальную копию
            </Button>
          </div>
        </div>
      ) : null}

      <ReleaseUploadStepper
        currentStep={step}
        maxReachedStep={maxStep}
        issueSteps={issueSteps}
        onStepClick={(target) => {
          if (!formDisabled && target !== step && target <= maxStep) goToStep(target)
        }}
      />

      {step === 1 ? (
        <div className="space-y-6">
          <div>
            <Label>Тип релиза *</Label>
            <div className="flex gap-2 mt-1">
              {(["single", "album"] as const).map((k) => (
                <Button
                  key={k}
                  type="button"
                  variant={kind === k ? "default" : "outline"}
                  onClick={() => setKind(k)}
                  disabled={formDisabled}
                >
                  {k === "single" ? "Сингл" : "Альбом"}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)] lg:items-start">
            <div className="space-y-4 min-w-0">
              <div className="grid gap-4 md:grid-cols-2 md:items-start">
                <div data-wizard-field={wizardFieldId("release-title")}>
                  <Label htmlFor="release-title">Название релиза *</Label>
                  <Input
                    id="release-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={100}
                    disabled={formDisabled}
                    required
                    aria-invalid={Boolean(titleError)}
                    aria-describedby={titleError ? "release-title-error" : undefined}
                  />
                  {titleError && (
                    <p id="release-title-error" className="mt-1 text-sm text-destructive">{titleError}</p>
                  )}
                </div>
                <div data-wizard-field={wizardFieldId("release-artist")}>
                  <Label htmlFor="release-artist">Имя артиста / название группы *</Label>
                  <Input
                    id="release-artist"
                    value={artistName}
                    onChange={(e) => setArtistName(e.target.value)}
                    maxLength={100}
                    disabled={formDisabled}
                    required
                    aria-invalid={Boolean(artistError)}
                    aria-describedby={artistError ? "release-artist-error" : undefined}
                  />
                  {artistError && (
                    <p id="release-artist-error" className="mt-1 text-sm text-destructive">{artistError}</p>
                  )}
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2 md:items-start">
                <div data-wizard-field={wizardFieldId("release-date")}>
                  <Label>Дата релиза *</Label>
                  <Popover open={datePopoverOpen} onOpenChange={setDatePopoverOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={cn(
                          "w-full justify-start hover:scale-100 hover:shadow-none hover:border-border focus-visible:ring-0 focus-visible:border-border active:scale-100",
                          !releaseDate && "text-muted-foreground",
                        )}
                        disabled={formDisabled}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {releaseDate ? format(releaseDate, "dd.MM.yyyy", { locale: ru }) : "Выберите дату"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        required
                        {...getReleaseCalendarView(releaseDate, occupiedReleaseDates, today)}
                        onSelect={(date) => {
                          if (occupiedReleaseDates.has(format(date, "yyyy-MM-dd"))) {
                            toast.error(RELEASE_DATE_OCCUPIED_MESSAGE)
                            return
                          }
                          setReleaseDate(date)
                          if (!releaseDate || !isSameDay(date, releaseDate)) {
                            setAcceptShortReleaseDate(false)
                          }
                          setDatePopoverOpen(false)
                        }}
                        autoFocus
                        showOutsideDays={false}
                        today={today}
                        startMonth={startOfMonth(today)}
                        disabled={(date) =>
                          formDisabled ||
                          (!isAgreedDate(date) && !isReleaseDateSelectable(date, today)) ||
                          occupiedReleaseDates.has(format(date, "yyyy-MM-dd"))
                        }
                        modifiers={{
                          occupied: (date) =>
                            occupiedReleaseDates.has(format(date, "yyyy-MM-dd")),
                          tierAccelerated: (date) =>
                            !formDisabled &&
                            !occupiedReleaseDates.has(format(date, "yyyy-MM-dd")) &&
                            calendarTier(date) === "accelerated",
                          tierFast: (date) =>
                            !formDisabled &&
                            !occupiedReleaseDates.has(format(date, "yyyy-MM-dd")) &&
                            calendarTier(date) === "fast",
                          tierStandard: (date) =>
                            !formDisabled &&
                            !occupiedReleaseDates.has(format(date, "yyyy-MM-dd")) &&
                            calendarTier(date) === "standard",
                        }}
                        modifiersClassNames={{
                          occupied:
                            "[&_button]:!bg-rose-500/25 [&_button]:!text-rose-900 [&_button]:!border [&_button]:!border-rose-500 [&_button]:!opacity-100 [&_button]:rounded-md [&_button]:line-through [[data-cabinet-theme=dark]_&_button]:!bg-rose-500/40 [[data-cabinet-theme=dark]_&_button]:!text-rose-50",
                          tierAccelerated:
                            "[&_button]:!bg-emerald-500/20 [&_button]:!text-emerald-900 [&_button]:!border [&_button]:!border-emerald-600/70 [&_button]:rounded-md [[data-cabinet-theme=dark]_&_button]:!bg-emerald-500/30 [[data-cabinet-theme=dark]_&_button]:!text-emerald-100 [[data-cabinet-theme=dark]_&_button]:!border-emerald-500/80",
                          tierFast:
                            "[&_button]:!bg-sky-500/20 [&_button]:!text-sky-900 [&_button]:!border [&_button]:!border-sky-600/70 [&_button]:rounded-md [[data-cabinet-theme=dark]_&_button]:!bg-sky-500/30 [[data-cabinet-theme=dark]_&_button]:!text-sky-100 [[data-cabinet-theme=dark]_&_button]:!border-sky-500/80",
                          tierStandard:
                            "[&_button]:!bg-orange-500/20 [&_button]:!text-orange-950 [&_button]:!border [&_button]:!border-orange-600/70 [&_button]:rounded-md [[data-cabinet-theme=dark]_&_button]:!bg-orange-500/25 [[data-cabinet-theme=dark]_&_button]:!text-orange-100 [[data-cabinet-theme=dark]_&_button]:!border-orange-500/70",
                        }}
                        classNames={{
                          today: "bg-transparent",
                          disabled:
                            "[&_button]:text-foreground/45 [&_button]:opacity-100 [[data-cabinet-theme=dark]_&_button]:text-muted-foreground [[data-cabinet-theme=dark]_&_button]:opacity-50",
                          selected:
                            "[&_button]:!bg-primary [&_button]:!text-primary-foreground [&_button]:!border-primary",
                        }}
                      />
                      <div className="space-y-1.5 border-t border-border px-3 py-2.5 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" />
                          <span>
                            {RELEASE_DATE_TIER_LABEL.accelerated}: {calendarPrice("accelerated")} ₽
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500" />
                          <span>
                            {RELEASE_DATE_TIER_LABEL.fast}: {calendarPrice("fast")} ₽
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-orange-500" />
                          <span>
                            {RELEASE_DATE_TIER_LABEL.standard}: {calendarPrice("standard")} ₽
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500" />
                          <span>Занято другим релизом этого артиста</span>
                        </div>
                      </div>
                    </PopoverContent>
                  </Popover>
                  {releaseDateOccupied ? (
                    <div className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                      {RELEASE_DATE_OCCUPIED_MESSAGE}
                    </div>
                  ) : null}
                  {dateError ? (
                    <p className="mt-1 text-xs text-destructive">{dateError}</p>
                  ) : pricingError ? null : quote.dateRetained ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">Дата согласована. Доплата за срок не требуется.</p>
                  ) : selectedReleaseTier ? (
                    <p
                      className={cn(
                        "mt-0.5 text-xs",
                        selectedReleaseTier === "standard"
                          ? "text-muted-foreground"
                          : "font-medium text-emerald-400",
                      )}
                    >
                      {RELEASE_DATE_TIER_LABEL[selectedReleaseTier]}:{" "}
                      {quote.dateRub.toLocaleString("ru-RU")} ₽
                    </p>
                  ) : null}
                  {showShortDateRisk ? (
                    <div
                      className="mt-2 space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3"
                      data-wizard-field={wizardFieldId("accept-short-date")}
                    >
                      <p className="text-xs font-medium text-amber-950 [[data-cabinet-theme=dark]_&]:text-amber-100">
                        Площадки могут не успеть проверить и доставить релиз вовремя. Стандартный срок и
                        питчинг - минимум за 14 календарных дней
                      </p>
                      <label className="flex items-start gap-2 text-sm">
                        <Checkbox
                          className="mt-0.5 shrink-0 border-amber-400 data-[state=checked]:border-amber-500 data-[state=checked]:bg-amber-500 data-[state=checked]:text-black dark:data-[state=checked]:border-amber-500 dark:data-[state=checked]:bg-amber-500"
                          checked={acceptShortReleaseDate}
                          onCheckedChange={(c) => setAcceptShortReleaseDate(c === true)}
                          disabled={formDisabled}
                        />
                        <span>Я принимаю риск короткого срока, отправить с этой датой</span>
                      </label>
                    </div>
                  ) : null}
                </div>
                <div>
                  <Label>UPC / EAN</Label>
                  <Input value={upc} onChange={(e) => setUpc(e.target.value)} maxLength={32} placeholder="Необязательно" disabled={formDisabled} />
                  <p className="text-xs text-muted-foreground mt-1">
                    Если у релиза уже есть UPC - укажите его. Если нет, мы присвоим код автоматически
                  </p>
                </div>
              </div>
              <StreamingServicesField
                value={streamingScope}
                onChange={applyStreamingScope}
                disabled={formDisabled}
                idPrefix="release-streaming"
              />
              <div className="flex flex-col gap-2 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:gap-4">
                <label className="flex min-w-0 flex-1 items-start gap-2 text-sm">
                  <Checkbox
                    className="mt-0.5 shrink-0 border-red-600 data-[state=checked]:border-red-600 data-[state=checked]:bg-red-600 data-[state=checked]:text-white dark:data-[state=checked]:border-red-600 dark:data-[state=checked]:bg-red-600"
                    checked={requestAiCover}
                    onCheckedChange={(c) => setRequestAiCover(c === true)}
                    disabled={formDisabled}
                  />
                  <span>Необходимо создание AI-обложки</span>
                </label>
                <div className="flex shrink-0 items-center justify-end gap-3 sm:ml-auto">
                  <span className="min-w-[7.5rem] text-right text-sm font-medium tabular-nums text-foreground">
                    {coverPriceLabel}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAiCoverInfoOpen(true)}
                    disabled={formDisabled}
                  >
                    Подробнее
                  </Button>
                </div>
              </div>
              {requestAiCover ? (
                <div className="space-y-1" data-wizard-field={wizardFieldId("ai-cover-comment")}>
                  <Label htmlFor="ai-cover-comment-step1">Пожелания / комментарии *</Label>
                  <Textarea
                    id="ai-cover-comment-step1"
                    value={aiCoverComment}
                    onChange={(e) => setAiCoverComment(e.target.value)}
                    rows={3}
                    className="resize-none"
                    placeholder="Стиль, референсы, цвета, текст на обложке"
                    disabled={formDisabled}
                  />
                  <p className="text-xs text-muted-foreground">Поле обязательно для заполнения.</p>
                </div>
              ) : null}
              {requestAiCover && !coverPreview ? (
                <p className="text-xs text-muted-foreground">
                  Обложку можно не загружать - услуга будет добавлена на шаге "Услуги" и оплачена при отправке.
                </p>
              ) : null}
            </div>

            <div
              className="space-y-3 lg:justify-self-end w-full max-w-[20rem]"
              data-wizard-field={wizardFieldId("release-cover")}
            >
              <Label>{requestAiCover ? "Обложка" : "Обложка *"}</Label>
              <div
                className="aspect-square w-full rounded-md border border-dashed border-border flex items-center justify-center overflow-hidden bg-muted/30 cursor-pointer"
                onClick={() => !formDisabled && coverInputRef.current?.click()}
              >
                {coverPreview ? (
                  <Image src={coverPreview} alt="" width={320} height={320} className="object-cover h-full w-full" unoptimized />
                ) : (
                  <Upload className="h-12 w-12 text-muted-foreground" />
                )}
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="min-w-0 flex-1"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={formDisabled}
                >
                  {saving ? <Spinner className="h-4 w-4" /> : "Выбрать файл"}
                </Button>
                {coverPreview ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    onClick={() => void handleClearCover()}
                    disabled={formDisabled}
                    aria-label="Удалить обложку"
                    title="Удалить обложку"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
              <p className="text-sm text-amber-950 [[data-cabinet-theme=dark]_&]:text-amber-200">
                JPEG или PNG, строго {COVER_REQUIRED_PX}×{COVER_REQUIRED_PX} px, до 20 MB.
              </p>
              <div data-wizard-field={wizardFieldId("cover-created-with-ai")}>
                <Label>Обложка создана при помощи ИИ *</Label>
                <Select
                  value={coverCreatedWithAi ?? undefined}
                  onValueChange={(v) => setCoverCreatedWithAi(v as CoverAiLevel)}
                  disabled={formDisabled}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Выберите" />
                  </SelectTrigger>
                  <SelectContent>
                    {COVER_AI_LEVELS.map((level) => (
                      <SelectItem key={level} value={level}>
                        {COVER_AI_LEVEL_LABELS[level]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void handleCoverFile(f)
                  e.target.value = ""
                }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <ReleaseFilesStep
          key={releaseId}
          releaseId={releaseId}
          kind={kind}
          tracks={tracks}
          uploadQueue={uploadQueue}
          isUploadingAudio={isUploadingAudio}
          formDisabled={formDisabled}
          handleAudioFiles={handleAudioFiles}
          onDelete={deleteTrack}
          persistTrackOrder={persistTrackOrder}
        />
      ) : null}

      {step === 3 ? (
        <div className="space-y-4">
          {showAlbumSharedFields ? (
            <AlbumSharedMetadataFields
              tracks={tracks}
              onApply={applyPatchToAllTracks}
              disabled={formDisabled}
              revealKey={albumSharedMetaRevealKey}
            />
          ) : null}
          <Accordion
            type="multiple"
            value={metaAccordionOpen}
            onValueChange={setMetaAccordionOpen}
            className="space-y-4"
          >
            {tracks.map((track, index) => (
              <AccordionItem
                key={track.id}
                value={track.id}
                className="overflow-hidden rounded-md border border-border px-4 last:border-b"
              >
                <TrackAccordionTrigger index={index} title={track.trackName.trim()} album={kind === "album"} />
                <AccordionContent className="pb-4">
                  <TrackMetadataFields
                    track={track}
                    onChange={(patch) => void updateTrackLocal(track.id, patch)}
                    showTransferFields
                    disabled={formDisabled}
                  />
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      ) : null}

      {step === 4 ? (
        <div className="space-y-6">
          {showAlbumSharedFields ? (
            <AlbumSharedAiLabelingFields
              tracks={tracks}
              onApply={applyAiLabelingToAllTracks}
              disabled={formDisabled}
              revealKey={albumSharedAiRevealKey}
            />
          ) : null}
          <Accordion
            type="multiple"
            value={aiLabelingAccordionOpen}
            onValueChange={setAiLabelingAccordionOpen}
            className="space-y-4"
          >
            {tracks.map((track, index) => (
              <AccordionItem
                key={track.id}
                value={track.id}
                className="overflow-hidden rounded-md border border-border px-4 last:border-b"
              >
                <TrackAccordionTrigger index={index} title={track.trackName.trim()} album={kind === "album"} />
                <AccordionContent className="pb-4">
                  <TrackAiLabelingFields
                    trackId={track.id}
                    value={track.aiLabeling}
                    disabled={formDisabled}
                    onChange={(next) => void updateTrackLocal(track.id, { aiLabeling: next })}
                  />
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      ) : null}

      {step === 5 ? (
        <CabinetUploadAdditionalServicesSection
          pricingUnavailable={!pricing || Boolean(pricingError)}
          pricing={pricing}
          quote={quote}
          formDisabled={formDisabled}
          layout="plain"
          requestAiCover={requestAiCover}
          aiCoverComment={aiCoverComment}
          setAiCoverComment={setAiCoverComment}
          renderAiCoverRow={(openAddonInfo) => (
            <div className="flex flex-col gap-2 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:gap-4">
              <label className="flex min-w-0 flex-1 items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5 shrink-0 border-red-600 data-[state=checked]:border-red-600 data-[state=checked]:bg-red-600 data-[state=checked]:text-white dark:data-[state=checked]:border-red-600 dark:data-[state=checked]:bg-red-600"
                  checked={requestAiCover}
                  onCheckedChange={(c) => setRequestAiCover(c === true)}
                  disabled={formDisabled}
                />
                <span>AI обложка для трека</span>
              </label>
              <div className="flex shrink-0 items-center justify-end gap-3 sm:ml-auto">
                <span className="min-w-[7.5rem] text-right text-sm font-medium tabular-nums text-foreground">{coverPriceLabel}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => openAddonInfo("aiCover")} disabled={formDisabled}>
                  Подробнее
                </Button>
              </div>
            </div>
          )}
          addonVerticalVideo={addonVerticalVideo}
          setAddonVerticalVideo={setAddonVerticalVideo}
          addonVerticalVideoCount={addonVerticalVideoCount}
          setAddonVerticalVideoCount={setAddonVerticalVideoCount}
          addonVerticalVideoComment={addonVerticalVideoComment}
          setAddonVerticalVideoComment={setAddonVerticalVideoComment}
          addonAiMastering={addonAiMastering}
          setAddonAiMastering={setAddonAiMastering}
          addonAiMasteringCount={addonAiMasteringCount}
          setAddonAiMasteringCount={setAddonAiMasteringCount}
          addonYandexVideoshot={addonYandexVideoshot}
          setAddonYandexVideoshot={setAddonYandexVideoshot}
          addonYandexVideoshotFileUrl={addonYandexVideoshotFileUrl}
          setAddonYandexVideoshotFileUrl={setAddonYandexVideoshotFileUrl}
          addonYandexVideoshotCreation={addonYandexVideoshotCreation}
          setAddonYandexVideoshotCreation={setAddonYandexVideoshotCreation}
          addonSpotifyVideoshot={addonSpotifyVideoshot}
          setAddonSpotifyVideoshot={setAddonSpotifyVideoshot}
          addonLyricsSync={addonLyricsSync}
          setAddonLyricsSync={setAddonLyricsSync}
          sectionClassName=""
        />
      ) : null}

      {step === 6 ? (
        <div className="space-y-6">
          {moderationNote ? (
            <ModerationNoteAside note={moderationNote} maxHeight={140} />
          ) : null}
          <div className="flex flex-col gap-4 rounded-lg bg-muted/20 p-4 sm:flex-row sm:items-start">
            {/* Фиксированный квадрат слева - не тянуть по высоте чеклиста (иначе перекрывает текст) */}
            <div className="relative mx-auto aspect-square w-full max-w-[16rem] shrink-0 overflow-hidden rounded-md bg-muted sm:mx-0 sm:h-56 sm:w-56 sm:max-w-none">
              {coverPreview ? (
                <Image
                  src={coverPreview}
                  alt="Обложка релиза"
                  fill
                  className="object-cover"
                  unoptimized
                  sizes="224px"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Upload className="h-8 w-8 text-muted-foreground" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-3">
              {reviewChecks.map((c, idx) => {
                const canJump = !c.ok && (Boolean(c.fieldId) || c.step !== step)
                const row = (
                  <>
                    {c.ok ? (
                      <Check className="h-4 w-4 text-green-500 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <span className="text-muted-foreground">{c.label}: </span>
                      <span
                        className={cn(
                          !c.ok &&
                            "text-amber-950 [[data-cabinet-theme=dark]_&]:text-amber-200",
                        )}
                      >
                        {c.value ?? (c.ok ? "OK" : "Не заполнено")}
                      </span>
                    </div>
                  </>
                )
                if (canJump) {
                  return (
                    <button
                      key={`${c.label}-${idx}`}
                      type="button"
                      className="flex w-full items-start gap-2 rounded-md text-left text-sm transition-colors hover:bg-muted/40 -mx-1 px-1 py-0.5"
                      onClick={() =>
                        focusStepIssue(
                          {
                            message: c.value ?? `Заполните "${c.label}"`,
                            fieldId: c.fieldId,
                            step: c.step,
                            trackId: c.trackId,
                          },
                          { toast: false },
                        )
                      }
                    >
                      {row}
                    </button>
                  )
                }
                return (
                  <div key={`${c.label}-${idx}`} className="flex items-start gap-2 text-sm">
                    {row}
                  </div>
                )
              })}
            </div>
          </div>
          {trackLimit ? <ReleaseTrackLimitNotice {...trackLimit} /> : null}
          {offerError ? (
            <div className="flex flex-wrap items-center gap-3 text-sm" role="alert">
              {offerError}
              <Button type="button" variant="outline" onClick={refreshOffer}>Повторить проверку</Button>
            </div>
          ) : offer && !quote.valid ? (
            <Button type="button" variant="outline" onClick={() => goToStep(5)}>Проверить количество услуг</Button>
          ) : null}
          <div
            className="flex flex-row items-start gap-3 rounded-md p-4"
            data-wizard-field={wizardFieldId("consent-offer")}
          >
            <Checkbox
              id="consent-offer"
              disabled={!offer || paymentTotal === null || formDisabled}
              checked={consentOffer}
              onCheckedChange={(c) => setConsentOffer(c === true)}
            />
            <Label htmlFor="consent-offer" className="block min-w-0 flex-1 cursor-pointer text-sm font-normal leading-snug [overflow-wrap:anywhere]">
              Я ознакомился(ась) и согласен(сна) с{" "}
              <Link href="/offer" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                публичной офертой и лицензионными условиями
              </Link>{" "}
              {offer ? `(редакция ${offer.revision})` : "(версия не загружена)"} *
            </Label>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <Button type="button" variant="outline" disabled={step <= 1 || formDisabled} onClick={() => goToStep(step - 1)}>
          <ChevronLeft className="h-4 w-4 mr-1" /> Назад
        </Button>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button
            type="button"
            variant="ghost"
            disabled={formDisabled || (!releaseId && !requestAiCover)}
            onClick={() => void saveDraft()}
          >
            {saving ? <Spinner className="h-4 w-4 mr-1" /> : <Save className="h-4 w-4 mr-1" />}
            Сохранить черновик
          </Button>
          {step < WIZARD_STEP_COUNT ? (
            <Button type="button" onClick={() => void handleNext()} disabled={formDisabled}>
              Далее
            </Button>
          ) : (
            <Button type="button" onClick={() => void handleSubmit()} disabled={paymentTotal === null || !offer || !consentOffer || formDisabled || releaseDateOccupied}>
              {submitting ? (
                <Spinner className="h-4 w-4 mr-1" />
              ) : paymentTotal !== null && paymentTotal > 0 ? (
                <CreditCard className="h-4 w-4 mr-1" />
              ) : null}
              {paymentTotal === null
                ? (offerError || offer ? "Стоимость недоступна" : "Проверяем стоимость…")
                : paymentTotal > 0 ? `Оплатить ${paymentTotal.toLocaleString("ru-RU")} ₽` : "Отправить на модерацию"}
            </Button>
          )}
        </div>
      </div>

      <CabinetUploadAiCoverInfoDialog
        open={aiCoverInfoOpen}
        onOpenChange={setAiCoverInfoOpen}
        priceLabel={coverPriceLabel}
      />
    </div>
  )
}
