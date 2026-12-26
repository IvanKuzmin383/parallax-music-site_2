"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { MAX_RELEASE_WAV_MIB, RELEASE_WAV_LIMIT_BYTES } from "@/lib/cabinet-wav-upload-limits"
import Link from "next/link"
import Image from "next/image"
import { format, startOfMonth } from "date-fns"
import { ru } from "date-fns/locale"
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  CalendarIcon,
  Check,
  ChevronLeft,
  CreditCard,
  GripVertical,
  Pause,
  Play,
  Save,
  Trash2,
  Upload,
  AlertCircle,
  X,
} from "lucide-react"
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
import { Progress } from "@/components/ui/progress"
import { Slider } from "@/components/ui/slider"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { normalizeArtistForPolicy } from "@/lib/artist-name-normalize"
import {
  isReleaseDateWeekend,
  RELEASE_DATE_OCCUPIED_MESSAGE,
  isReleaseDateOccupyingStatus,
  toReleaseDateYyyyMmDd,
} from "@/lib/release-date-validation"
import {
  getEarliestAvailableReleaseDate,
  getReleaseDateCalendarTier,
  getReleaseDateTier,
  getReleaseDateTierPriceRub,
  isReleaseDateSelectable,
  isShortReleaseDate,
  parseReleaseDateInput,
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
import {
  CabinetUploadAdditionalServicesSection,
  computeSelectedUploadAddonsTotalRub,
} from "@/components/cabinet-upload-additional-services-section"
import { CabinetUploadAiCoverInfoDialog } from "@/components/cabinet-upload-ai-cover-info-dialog"
import type { Release, ReleaseKind } from "@/lib/releases"
import {
  COVER_AI_LEVEL_LABELS,
  COVER_AI_LEVELS,
  type CoverAiLevel,
} from "@/lib/cover-ai-level"
import type { Track } from "@/lib/tracks"
import {
  AI_COVER_REQUEST_PRICE_RUB,
  normalizeStreamingScope,
  type TrackStreamingScope,
} from "@/lib/track-constants"
import {
  StreamingServicesField,
  streamingScopeShortLabel,
} from "@/components/streaming-services-field"
import { getFirstTrackMetadataIssue } from "@/lib/track-meta-validation"
import {
  revealWizardFieldWhenReady,
  wizardFieldId,
  wizardTrackFieldId,
} from "@/lib/cabinet-wizard-field-focus"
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
import {
  aiLabelingModeLabel,
  validateTrackAiLabeling,
} from "@/lib/track-ai-labeling"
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

type AudioUploadItem = {
  id: string
  fileName: string
  progress: number
  status: "pending" | "uploading" | "done" | "error"
  error?: string
}

type WizardProps = {
  releaseId?: string
}

export function ReleaseUploadWizard({ releaseId: initialReleaseId }: WizardProps) {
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
  const [profileCompleteForUpload, setProfileCompleteForUpload] = useState<boolean | null>(null)
  const [uploadQueue, setUploadQueue] = useState<AudioUploadItem[]>([])

  const [kind, setKind] = useState<ReleaseKind>("single")
  const [title, setTitle] = useState("")
  const [artistName, setArtistName] = useState("")
  const [releaseDate, setReleaseDate] = useState<Date | undefined>()
  const [datePopoverOpen, setDatePopoverOpen] = useState(false)
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => getEarliestAvailableReleaseDate())
  const [upc, setUpc] = useState("")
  const [streamingScope, setStreamingScope] = useState<TrackStreamingScope>("all")
  const [coverPreview, setCoverPreview] = useState<string | null>(null)
  const [consentOffer, setConsentOffer] = useState(false)
  /** Подтверждение совпадения текста песни - по trackId. */
  const [requestAiCover, setRequestAiCover] = useState(false)
  const [aiCoverComment, setAiCoverComment] = useState("")
  const [aiCoverInfoOpen, setAiCoverInfoOpen] = useState(false)
  const [coverCreatedWithAi, setCoverCreatedWithAi] = useState<CoverAiLevel | null>(null)
  const [acceptShortReleaseDate, setAcceptShortReleaseDate] = useState(false)

  const earliestAvailableDate = useMemo(() => getEarliestAvailableReleaseDate(), [])
  const selectedReleaseTier = releaseDate ? getReleaseDateTier(releaseDate) : null
  const showShortDateRisk = Boolean(releaseDate && isShortReleaseDate(releaseDate))
  const { releases: existingReleases } = useCabinetReleases()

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

  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null)
  const [isAudioPlaying, setIsAudioPlaying] = useState(false)
  const [audioTime, setAudioTime] = useState(0)
  const [audioDuration, setAudioDuration] = useState(0)
  const [metaAccordionOpen, setMetaAccordionOpen] = useState<string[]>([])
  const [albumSharedMetaRevealKey, setAlbumSharedMetaRevealKey] = useState(0)
  const [albumSharedAiRevealKey, setAlbumSharedAiRevealKey] = useState(0)
  const [aiLabelingAccordionOpen, setAiLabelingAccordionOpen] = useState<string[]>([])
  const [dragTrackIndex, setDragTrackIndex] = useState<number | null>(null)
  const [dragOverTrackIndex, setDragOverTrackIndex] = useState<number | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioSeekingRef = useRef(false)
  const coverInputRef = useRef<HTMLInputElement>(null)
  const audioInputRef = useRef<HTMLInputElement>(null)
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

  const paymentTotal = useMemo(() => {
    const addonsRub = computeSelectedUploadAddonsTotalRub({
      requestAiCover,
      addonVerticalVideo,
      addonVerticalVideoCount,
      addonAiMastering,
      addonAiMasteringCount,
      addonYandexVideoshot,
      addonYandexVideoshotCreation,
      addonSpotifyVideoshot,
      addonLyricsSync,
      addonLyricsSyncCount: Math.max(1, tracks.length || 1),
    })
    const releaseDateRub = releaseDate ? getReleaseDateTierPriceRub(releaseDate) : 0
    return addonsRub + releaseDateRub
  }, [
    requestAiCover,
    addonVerticalVideo,
    addonVerticalVideoCount,
    addonAiMastering,
    addonAiMasteringCount,
    addonYandexVideoshot,
    addonYandexVideoshotCreation,
    addonSpotifyVideoshot,
    addonLyricsSync,
    tracks.length,
    releaseDate,
  ])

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
    const date = parseReleaseDateInput(handoff.releaseDate ?? "")
    if (!releaseDate && date && isReleaseDateSelectable(date)) {
      setReleaseDate(date)
      setCalendarMonth(date)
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
    void (async () => {
      try {
        const res = await fetch("/api/cabinet/user", { credentials: "include" })
        if (!res.ok) {
          setProfileCompleteForUpload(false)
          return
        }
        const data = (await res.json()) as {
          user?: {
            profileCompleteForUpload?: boolean
            canUploadRelease?: boolean
            uploadBlockReason?: string | null
          }
        }
        setProfileCompleteForUpload(data.user?.profileCompleteForUpload === true)

        // Новый и существующий черновик: без активной подписки - paywall / профиль
        if (data.user?.canUploadRelease === false) {
          const reason =
            data.user.uploadBlockReason?.trim() || UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED
          handleUploadBlock(reason)
          router.replace(
            isUploadSubscriptionPaywallReason(reason)
              ? "/cabinet/subscription"
              : "/cabinet/settings?tab=profile"
          )
        }
      } catch {
        setProfileCompleteForUpload(false)
      }
    })()
  }, [initialReleaseId, router, handleUploadBlock])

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
    const loadedDate = r.releaseDate ? new Date(r.releaseDate) : undefined
    setReleaseDate(loadedDate)
    if (loadedDate) setCalendarMonth(loadedDate)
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
      const res = await fetch(`/api/cabinet/releases/${id}`, { credentials: "include" })
      const data = await parseCabinetApiJson<{ release?: Release; tracks?: Track[] }>(res)
      if (!res.ok || !data.release) {
        toast.error(data.error ?? "Релиз не найден")
        router.push("/cabinet/upload")
        return
      }
      syncFromRelease(data.release, data.tracks ?? [])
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
    if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return
    const [y, m, d] = raw.split("-").map(Number)
    const parsed = new Date(y, m - 1, d)
    if (isReleaseDateWeekend(parsed) || !isReleaseDateSelectable(parsed)) {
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
    const payment = searchParams.get("payment")
    if (payment === "return" && releaseId && step === 6) {
      void (async () => {
        const res = await fetch(`/api/cabinet/releases/${releaseId}/submit`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        })
        const data = await parseCabinetApiJson(res)
        if (res.ok) {
          toast.success("Оплата получена, релиз отправлен на модерацию")
          router.push("/cabinet/distribution/music")
        } else if (data.error?.includes("оплатите")) {
          toast.message("Ожидаем подтверждение оплаты…")
        }
      })()
    }
    if (payment === "fail") {
      toast.error("Оплата не завершена")
    }
  }, [searchParams, releaseId, step, router])

  useEffect(() => {
    const s = Math.min(WIZARD_STEP_COUNT, Math.max(1, stepFromUrl))
    setStep(s)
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

  const buildReleasePatch = () => ({
    kind,
    title,
    artistName,
    releaseDate: releaseDate ? format(releaseDate, "yyyy-MM-dd") : null,
    upc: upc || null,
    wizardStep: step,
    requestAiCover,
    coverCreatedWithAi,
    acceptShortReleaseDate: showShortDateRisk ? acceptShortReleaseDate : false,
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
          body: JSON.stringify(buildTrackMetadataPatch(track)),
        })
        return res.ok
      })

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

  const saveDraft = async (silent = false): Promise<boolean> => {
    let id = releaseId
    if (!id) {
      if (!requestAiCover) {
        if (!silent) toast.error("Сначала загрузите обложку - черновик создастся автоматически")
        return false
      }
      setSaving(true)
      try {
        const createdId = await createDraftWithoutCover()
        if (!createdId) return false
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
        return false
      }

      const res = await fetch(`/api/cabinet/releases/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildReleasePatch()),
      })
      const data = await parseCabinetApiJson<{ release?: Release }>(res)
      if (!res.ok || !data.release) {
        toast.error(data.error ?? "Не удалось сохранить")
        return false
      }
      setRelease(data.release)
      if (!silent) toast.success("Черновик сохранён")
      return true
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
    if (playingTrackId === trackId) stopAudio()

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

  const reorderTracksByIndex = async (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= tracks.length || to >= tracks.length) return
    const next = [...tracks]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    await persistTrackOrder(next)
  }

  const moveTrack = async (index: number, direction: -1 | 1) => {
    await reorderTracksByIndex(index, index + direction)
  }

  const formatAudioClock = (sec: number) => {
    if (!Number.isFinite(sec) || sec < 0) return "0:00"
    const m = Math.floor(sec / 60)
    const s = Math.floor(sec % 60)
    return `${m}:${String(s).padStart(2, "0")}`
  }

  const readAudioDuration = (audio: HTMLAudioElement): number => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration
    try {
      if (audio.seekable.length > 0) {
        const end = audio.seekable.end(audio.seekable.length - 1)
        if (Number.isFinite(end) && end > 0) return end
      }
    } catch {
      // ignore
    }
    return 0
  }

  const syncAudioDuration = (audio: HTMLAudioElement) => {
    const next = readAudioDuration(audio)
    if (next > 0) setAudioDuration(next)
  }

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.src = ""
      audioRef.current = null
    }
    setPlayingTrackId(null)
    setIsAudioPlaying(false)
    setAudioTime(0)
    setAudioDuration(0)
  }, [])

  const togglePlay = (trackId: string) => {
    if (!releaseId) return

    if (playingTrackId === trackId && audioRef.current) {
      if (isAudioPlaying) {
        audioRef.current.pause()
        setIsAudioPlaying(false)
      } else {
        void audioRef.current.play().catch(() => toast.error("Не удалось воспроизвести"))
      }
      return
    }

    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.src = ""
    }

    const audio = new Audio(`/api/cabinet/releases/${releaseId}/audio/${trackId}`)
    audio.preload = "auto"
    audioRef.current = audio
    audioSeekingRef.current = false
    setPlayingTrackId(trackId)
    setIsAudioPlaying(false)
    setAudioTime(0)
    setAudioDuration(0)

    audio.ontimeupdate = () => {
      if (!audioSeekingRef.current) setAudioTime(audio.currentTime)
      syncAudioDuration(audio)
    }
    audio.onloadedmetadata = () => syncAudioDuration(audio)
    audio.ondurationchange = () => syncAudioDuration(audio)
    audio.onloadeddata = () => syncAudioDuration(audio)
    audio.oncanplay = () => syncAudioDuration(audio)
    audio.onended = () => {
      setIsAudioPlaying(false)
      setAudioTime(0)
    }
    audio.onplay = () => setIsAudioPlaying(true)
    audio.onpause = () => setIsAudioPlaying(false)

    void audio.play().catch(() => {
      toast.error("Не удалось воспроизвести")
      stopAudio()
    })
  }

  const seekAudio = (nextTime: number) => {
    const audio = audioRef.current
    if (!audio || !Number.isFinite(nextTime)) return
    const duration = readAudioDuration(audio)
    const capped =
      duration > 0
        ? Math.min(Math.max(0, nextTime), duration)
        : Math.max(0, nextTime)
    try {
      audio.currentTime = capped
      setAudioTime(capped)
    } catch {
      toast.error("Перемотка пока недоступна")
    }
  }

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) stopAudio()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [stopAudio])

  useEffect(() => {
    if (step !== 2) stopAudio()
  }, [step, stopAudio])

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.src = ""
        audioRef.current = null
      }
    }
  }, [])

  type StepIssue = {
    message: string
    fieldId?: string
    step: number
    trackId?: string
  }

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
    if (isReleaseDateWeekend(releaseDate)) {
      return {
        message: "Дата публикации не может приходиться на выходной",
        fieldId: wizardFieldId("release-date"),
        step: 1,
      }
    }
    if (!isReleaseDateSelectable(releaseDate)) {
      return {
        message: "Дата публикации не может быть в прошлом",
        fieldId: wizardFieldId("release-date"),
        step: 1,
      }
    }
    if (occupiedReleaseDates.has(format(releaseDate, "yyyy-MM-dd"))) {
      return {
        message: RELEASE_DATE_OCCUPIED_MESSAGE,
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
    if (isShortReleaseDate(releaseDate) && !acceptShortReleaseDate) {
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

  const focusStepIssue = useCallback(
    (issue: StepIssue, options?: { toast?: boolean }) => {
      if (options?.toast !== false) toast.error(issue.message)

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
        await saveDraft(true)
      }
    }
    if (step === 2) {
      const err = validateStep2()
      if (err) {
        focusStepIssue(err)
        return
      }
      await saveDraft(true)
    }
    if (step === 3) {
      const err = validateStep3()
      if (err) {
        focusStepIssue(err)
        return
      }
      await saveDraft(true)
    }
    if (step === 4) {
      const err = validateStep4()
      if (err) {
        focusStepIssue(err)
        return
      }
      await saveDraft(true)
    }
    if (step === 5) {
      const err = validateStep5()
      if (err) {
        focusStepIssue(err)
        return
      }
      await saveDraft(true)
    }
    goToStep(step + 1)
  }

  const handleSubmit = async () => {
    if (!consentOffer) {
      focusStepIssue({
        message: "Подтвердите согласие с публичной офертой",
        fieldId: wizardFieldId("consent-offer"),
        step: 6,
      })
      return
    }
    if (releaseDate && occupiedReleaseDates.has(format(releaseDate, "yyyy-MM-dd"))) {
      focusStepIssue({
        message: RELEASE_DATE_OCCUPIED_MESSAGE,
        fieldId: wizardFieldId("release-date"),
        step: 1,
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
    if (!releaseId) return
    if (submitting) return
    setSubmitting(true)
    try {
      await saveDraft(true)
      if (paymentTotal > 0) {
        const prep = await fetch(`/api/cabinet/releases/${releaseId}/submit`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "prepare_payment" }),
        })
        const prepData = await parseCabinetApiJson(prep)
        if (!prep.ok) {
          toast.error(prepData.error ?? "Ошибка подготовки оплаты")
          return
        }
        const payRes = await fetch(`/api/cabinet/releases/${releaseId}/payment/create`, {
          method: "POST",
          credentials: "include",
        })
        const payData = await parseCabinetApiJson<{ paymentUrl?: string; paid?: boolean; error?: string }>(
          payRes
        )
        if (payRes.ok && payData.paid) {
          toast.success("Оплата с баланса прошла успешно")
          // продолжаем submit после оплаты допов
        } else if (payRes.ok && payData.paymentUrl) {
          toast.error("Оплата картой отключена. Пополните баланс и повторите.")
          return
        } else {
          toast.error(payData.error ?? "Не удалось оплатить с баланса")
          return
        }
      }

      const res = await fetch(`/api/cabinet/releases/${releaseId}/submit`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      const data = await parseCabinetApiJson(res)
      if (!res.ok) {
        toast.error(data.error ?? "Не удалось отправить")
        return
      }
      toast.success("Релиз отправлен на модерацию")
      router.push("/cabinet/distribution/music")
    } finally {
      setSubmitting(false)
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
        ok: Boolean(releaseDate) && !releaseDateOccupied,
        label: "Дата релиза",
        value: releaseDateOccupied
          ? "Дата занята - выберите другую"
          : releaseDate
            ? format(releaseDate, "dd.MM.yyyy", { locale: ru })
            : undefined,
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
    if (selectedReleaseTier && RELEASE_DATE_TIER_PRICE_RUB[selectedReleaseTier] > 0) {
      items.push({
        ok: true,
        label: "Услуга",
        value: `${RELEASE_DATE_TIER_LABEL[selectedReleaseTier]}: ${RELEASE_DATE_TIER_PRICE_RUB[selectedReleaseTier]}₽`,
        step: 5,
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
    if (paymentTotal > 0) {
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

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }

  return (
    <div className="w-full space-y-6 pb-12">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/cabinet/distribution/music"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <h1 className="min-w-0 truncate text-xl font-semibold">
          Новый релиз
          {artistName.trim() || title.trim()
            ? ` ${[artistName.trim(), title.trim()].filter(Boolean).join(" - ")}`
            : ""}
        </h1>
      </div>

      {profileCompleteForUpload === false ? <CabinetUploadProfileGateBanner /> : null}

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
          if (target !== step && target <= maxStep) goToStep(target)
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
                  <Label>Название релиза *</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} disabled={formDisabled} />
                </div>
                <div data-wizard-field={wizardFieldId("release-artist")}>
                  <Label>Имя артиста / название группы *</Label>
                  <Input value={artistName} onChange={(e) => setArtistName(e.target.value)} maxLength={100} disabled={formDisabled} />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2 md:items-start">
                <div data-wizard-field={wizardFieldId("release-date")}>
                  <Label>Дата релиза *</Label>
                  <Popover
                    open={datePopoverOpen}
                    onOpenChange={(open) => {
                      setDatePopoverOpen(open)
                      if (open) {
                        const focusDate = releaseDate ?? earliestAvailableDate
                        setCalendarMonth(focusDate)
                        if (!releaseDate) {
                          let candidate = earliestAvailableDate
                          for (let i = 0; i < 60; i++) {
                            const ymd = format(candidate, "yyyy-MM-dd")
                            if (
                              isReleaseDateSelectable(candidate) &&
                              !occupiedReleaseDates.has(ymd)
                            ) {
                              setReleaseDate(candidate)
                              break
                            }
                            candidate = new Date(candidate)
                            candidate.setDate(candidate.getDate() + 1)
                          }
                        }
                      }
                    }}
                  >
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
                        month={calendarMonth}
                        onMonthChange={setCalendarMonth}
                        selected={releaseDate}
                        onSelect={(date) => {
                          if (date && occupiedReleaseDates.has(format(date, "yyyy-MM-dd"))) {
                            toast.error(RELEASE_DATE_OCCUPIED_MESSAGE)
                            return
                          }
                          setReleaseDate(date)
                          if (date && !isShortReleaseDate(date)) {
                            setAcceptShortReleaseDate(false)
                          }
                          if (date) setDatePopoverOpen(false)
                        }}
                        autoFocus
                        showOutsideDays={false}
                        startMonth={startOfMonth(new Date())}
                        disabled={(date) =>
                          formDisabled ||
                          !isReleaseDateSelectable(date) ||
                          occupiedReleaseDates.has(format(date, "yyyy-MM-dd"))
                        }
                        modifiers={{
                          occupied: (date) =>
                            occupiedReleaseDates.has(format(date, "yyyy-MM-dd")),
                          tierAccelerated: (date) =>
                            !formDisabled &&
                            !occupiedReleaseDates.has(format(date, "yyyy-MM-dd")) &&
                            getReleaseDateCalendarTier(date) === "accelerated",
                          tierFast: (date) =>
                            !formDisabled &&
                            !occupiedReleaseDates.has(format(date, "yyyy-MM-dd")) &&
                            getReleaseDateCalendarTier(date) === "fast",
                          tierStandard: (date) =>
                            !formDisabled &&
                            !occupiedReleaseDates.has(format(date, "yyyy-MM-dd")) &&
                            getReleaseDateCalendarTier(date) === "standard",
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
                            {RELEASE_DATE_TIER_LABEL.accelerated}: {RELEASE_DATE_TIER_PRICE_RUB.accelerated}₽
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500" />
                          <span>
                            {RELEASE_DATE_TIER_LABEL.fast}: {RELEASE_DATE_TIER_PRICE_RUB.fast}₽
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-orange-500" />
                          <span>
                            {RELEASE_DATE_TIER_LABEL.standard}: {RELEASE_DATE_TIER_PRICE_RUB.standard}₽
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
                  {selectedReleaseTier ? (
                    <p
                      className={cn(
                        "mt-0.5 text-xs",
                        selectedReleaseTier === "standard"
                          ? "text-muted-foreground"
                          : "font-medium text-emerald-400",
                      )}
                    >
                      {RELEASE_DATE_TIER_LABEL[selectedReleaseTier]}:{" "}
                      {RELEASE_DATE_TIER_PRICE_RUB[selectedReleaseTier]}₽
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
                    {AI_COVER_REQUEST_PRICE_RUB} руб. / шт.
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
        <div className="space-y-4" data-wizard-field={wizardFieldId("release-tracks")}>
          <p className="text-sm text-muted-foreground">
            Формат файла: *.wav · Частота дискретизации: 44 100 Гц · Стерео · меньше {MAX_RELEASE_WAV_MIB} МиБ
            {kind === "album" ? " · можно выбрать или перетащить несколько файлов" : ""}
          </p>
          <div
            className={cn(
              "border border-dashed border-border rounded-lg p-8 text-center transition-colors",
              formDisabled ? "opacity-50 pointer-events-none" : "cursor-pointer hover:bg-muted/30",
              isUploadingAudio && "border-primary/50 bg-primary/5"
            )}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              if (formDisabled) return
              void handleAudioFiles(e.dataTransfer.files)
            }}
            onClick={() => !formDisabled && audioInputRef.current?.click()}
          >
            {isUploadingAudio ? (
              <Spinner className="h-10 w-10 mx-auto text-primary mb-2" />
            ) : (
              <Upload className="h-10 w-10 mx-auto text-muted-foreground mb-2" />
            )}
            <p className="text-sm">
              {isUploadingAudio
                ? "Идёт загрузка - не закрывайте страницу"
                : "Перетащите WAV сюда или нажмите для выбора"}
            </p>
          </div>
          <input
            ref={audioInputRef}
            type="file"
            accept=".wav,audio/wav"
            multiple={kind === "album"}
            className="hidden"
            disabled={formDisabled}
            onChange={(e) => {
              if (e.target.files?.length) void handleAudioFiles(e.target.files)
              e.target.value = ""
            }}
          />
          {uploadQueue.some((item) => item.status !== "done") ? (
            <ul className="space-y-2">
              {uploadQueue
                .filter((item) => item.status !== "done")
                .map((item) => (
                <li key={item.id} className="rounded-md border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate">{item.fileName}</span>
                    <span className="text-muted-foreground shrink-0">
                      {item.status === "pending" && "В очереди"}
                      {item.status === "uploading" && `${item.progress}%`}
                      {item.status === "error" && "Ошибка"}
                    </span>
                  </div>
                  {item.status === "uploading" ? <Progress value={item.progress} /> : null}
                  {item.error ? <p className="text-xs text-destructive">{item.error}</p> : null}
                </li>
              ))}
            </ul>
          ) : null}
          <ul className="space-y-2">
            {tracks.map((track, index) => {
              const isActive = playingTrackId === track.id
              const canReorder = kind === "album" && tracks.length > 1 && !formDisabled
              return (
              <li
                key={track.id}
                className={cn(
                  "flex items-center gap-2 rounded-md border border-border p-3 transition-colors",
                  dragTrackIndex === index && "opacity-50",
                  dragOverTrackIndex === index && dragTrackIndex !== index && "border-primary bg-primary/5",
                )}
                onDragOver={(e) => {
                  if (!canReorder || dragTrackIndex === null) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = "move"
                  if (dragOverTrackIndex !== index) setDragOverTrackIndex(index)
                }}
                onDrop={(e) => {
                  if (!canReorder || dragTrackIndex === null) return
                  e.preventDefault()
                  e.stopPropagation()
                  const from = dragTrackIndex
                  setDragTrackIndex(null)
                  setDragOverTrackIndex(null)
                  void reorderTracksByIndex(from, index)
                }}
                onDragEnd={() => {
                  setDragTrackIndex(null)
                  setDragOverTrackIndex(null)
                }}
              >
                {canReorder ? (
                  <div
                    className="cursor-grab touch-none text-muted-foreground active:cursor-grabbing"
                    draggable
                    role="button"
                    tabIndex={0}
                    aria-label={`Перетащить трек ${index + 1}`}
                    onDragStart={(e) => {
                      setDragTrackIndex(index)
                      e.dataTransfer.effectAllowed = "move"
                      e.dataTransfer.setData("text/plain", track.id)
                    }}
                  >
                    <GripVertical className="h-4 w-4" />
                  </div>
                ) : null}
                <span className="text-sm text-muted-foreground w-6 shrink-0">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate text-sm sm:max-w-[40%] md:max-w-[12rem]">
                  {track.trackName.trim() || `Трек ${index + 1}`}
                </span>
                {isActive ? (
                  <div className="flex min-w-0 flex-[1.5] items-center gap-2">
                    <span className="w-10 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                      {formatAudioClock(audioTime)}
                    </span>
                    <Slider
                      className="min-w-0 flex-1"
                      min={0}
                      max={Math.max(audioDuration, audioTime, 0.1)}
                      step={0.1}
                      value={[Math.min(audioTime, Math.max(audioDuration, audioTime, 0.1))]}
                      disabled={!isActive}
                      aria-label="Перемотка трека"
                      onValueChange={(vals) => {
                        audioSeekingRef.current = true
                        setAudioTime(vals[0] ?? 0)
                      }}
                      onValueCommit={(vals) => {
                        seekAudio(vals[0] ?? 0)
                        audioSeekingRef.current = false
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                    />
                    <span className="w-10 shrink-0 text-[11px] tabular-nums text-muted-foreground">
                      {formatAudioClock(audioDuration)}
                    </span>
                  </div>
                ) : (
                  <div className="hidden min-w-0 flex-[1.5] sm:block" />
                )}
                <Button type="button" size="icon" variant="ghost" disabled={formDisabled} onClick={() => togglePlay(track.id)}>
                  {isActive && isAudioPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </Button>
                {kind === "album" ? (
                  <>
                    <Button type="button" size="icon" variant="ghost" disabled={index === 0 || formDisabled} onClick={() => void moveTrack(index, -1)}>
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button type="button" size="icon" variant="ghost" disabled={index === tracks.length - 1 || formDisabled} onClick={() => void moveTrack(index, 1)}>
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                  </>
                ) : null}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  disabled={formDisabled}
                  aria-label="Удалить аудиофайл"
                  title="Удалить"
                  onClick={() => void deleteTrack(track.id)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </li>
              )
            })}
          </ul>
        </div>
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
                <AccordionTrigger className="py-4 hover:no-underline">
                  <span className="flex min-w-0 items-center gap-3 text-left">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">
                      {index + 1}
                    </span>
                    <span className="min-w-0 truncate font-semibold">
                      {kind === "album"
                        ? `Трек ${index + 1}: ${track.trackName.trim() || "без названия"}`
                        : track.trackName.trim() || `Трек ${index + 1}`}
                    </span>
                  </span>
                </AccordionTrigger>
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
                <AccordionTrigger className="py-4 hover:no-underline">
                  <span className="flex min-w-0 items-center gap-3 text-left">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">
                      {index + 1}
                    </span>
                    <span className="min-w-0 truncate font-semibold">
                      {kind === "album"
                        ? `Трек ${index + 1}: ${track.trackName.trim() || "без названия"}`
                        : track.trackName.trim() || `Трек ${index + 1}`}
                    </span>
                  </span>
                </AccordionTrigger>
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
                <span className="min-w-[7.5rem] text-right text-sm font-medium tabular-nums text-foreground">500 руб. / шт.</span>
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
          addonLyricsSyncCount={Math.max(1, tracks.length || 1)}
          afterPaymentSubject={kind === "album" ? "альбом" : "трек"}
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
                    <div className="min-w-0">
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
          <div
            className="flex flex-row items-start gap-3 rounded-md p-4"
            data-wizard-field={wizardFieldId("consent-offer")}
          >
            <Checkbox
              id="consent-offer"
              checked={consentOffer}
              onCheckedChange={(c) => setConsentOffer(c === true)}
            />
            <Label htmlFor="consent-offer" className="text-sm font-normal cursor-pointer leading-snug">
              Я ознакомился(ась) и согласен(сна) с{" "}
              <Link href="/offer" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                публичной офертой и лицензионными условиями
              </Link>{" "}
              *
            </Label>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border">
        <Button type="button" variant="outline" disabled={step <= 1 || formDisabled} onClick={() => goToStep(step - 1)}>
          <ChevronLeft className="h-4 w-4 mr-1" /> Назад
        </Button>
        <div className="flex gap-2">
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
            <Button type="button" onClick={() => void handleSubmit()} disabled={submitting || !consentOffer || formDisabled || releaseDateOccupied}>
              {submitting ? (
                <Spinner className="h-4 w-4 mr-1" />
              ) : paymentTotal > 0 ? (
                <CreditCard className="h-4 w-4 mr-1" />
              ) : null}
              {paymentTotal > 0 ? `Оплатить ${paymentTotal.toLocaleString("ru-RU")} ₽` : "Отправить на модерацию"}
            </Button>
          )}
        </div>
      </div>

      <CabinetUploadAiCoverInfoDialog open={aiCoverInfoOpen} onOpenChange={setAiCoverInfoOpen} />
    </div>
  )
}
