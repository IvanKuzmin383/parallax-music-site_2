"use client"

import { useState, useEffect, useEffectEvent, useMemo, useCallback } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { toast } from "sonner"
import { format, parseISO } from "date-fns"
import { ru } from "date-fns/locale"
import {
  Eye,
  Download,
  Image as ImageIcon,
  Trash2,
  Link2,
  Save,
  FileCheck,
  CalendarIcon,
  Users,
  Info,
  Loader2,
  Wand2,
  Search,
  FileAudio,
  FileText,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Tags,
} from "lucide-react"
import { AdminSectionNav } from "@/components/admin-section-nav"
import {
  AdminTracksStatsBar,
  type TracksViewFilter,
} from "@/components/admin-tracks-stats-bar"
import type { Track, TrackStatus } from "@/lib/tracks"
import { resolveTrackDisplayName } from "@/lib/track-display-name"
import type { UploadAddonBundleItem } from "@/lib/orders"
import { formatUploadAddonBundleLine } from "@/lib/upload-addon-bundle-display"
import ruMessages from "@/messages/ru.json"
import type { UploadDraft, UploadDraftStatus } from "@/lib/upload-drafts"
import {
  changedAlbumPlatformLinks,
  normalizePlatformLinks,
  sharedAlbumPlatformLinks,
  SMARTLINK_PLATFORMS,
  type PlatformLinks,
} from "@/lib/smartlink-platforms"
import { smartlinkPublicUrl } from "@/lib/smartlink-public-origin"
import { Input } from "@/components/ui/input"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Textarea } from "@/components/ui/textarea"
import { AdminModerationNoteTemplates } from "@/components/admin-moderation-note-templates"
import { AdminReleaseEntityVersions } from "@/components/admin-release-entity-versions"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Calendar } from "@/components/ui/calendar"
import { AI_COVER_REQUEST_PRICE_RUB } from "@/lib/track-constants"
import { cn } from "@/lib/utils"
import { DEFAULT_RELEASE_LABEL_NAME } from "@/lib/release-label"
import { parseLocalDateFromYyyyMmDd, toReleaseDateYyyyMmDd } from "@/lib/release-date-validation"
import { fetchAdminArtistsIndex, fetchAdminTracksAllMatching, fetchAdminTracksForArtist } from "@/lib/admin-tracks-fetch"
import {
  type AdminArtistIndexItem,
  type AdminTracksListQuery,
  type AdminTracksStats,
} from "@/lib/admin-tracks-query-shared"
import {
  type AdminAlbum,
  type TrackDraft,
  buildTrackReleaseDatePatch,
  buildUploadDraftPayloadFromEditor,
  getReleaseLabelName,
  trackToDraft,
  transferDistributorValidationError,
  uploadDraftToTrackDraft,
} from "./track-editor-model"
import { useTrackMediaUploads } from "./use-track-media-uploads"
import { TrackAudioPlayer } from "./track-audio-player"
import { AudioReadinessCheck } from "./audio-readiness"
import { TrackContentTab } from "./track-content-tab"
import { TrackDistributionTab } from "./track-distribution-tab"
import { TrackReleaseTab } from "./track-release-tab"

const STATUS_OPTIONS: { value: TrackStatus; label: string }[] = [
  { value: "upload_pending", label: "Требуется доработка" },
  { value: "on_moderation", label: "На модерации" },
  { value: "sent_to_platforms", label: "Отправлен агрегатору" },
  { value: "approved_by_platforms", label: "Отправлен на площадки" },
  { value: "released", label: "Выпущен" },
  { value: "rejected", label: "Отклонено" },
  { value: "postponed", label: "Отозван" },
]
function adminStatusHeaderTone(status: string): string {
  switch (status) {
    case "released":
      return "bg-emerald-500/15 text-emerald-200 ring-emerald-500/35"
    case "on_moderation":
      return "bg-amber-500/15 text-amber-100 ring-amber-500/35"
    case "rejected":
      return "bg-red-500/15 text-red-200 ring-red-500/35"
    case "upload_pending":
      return "bg-orange-500/15 text-orange-100 ring-orange-500/35"
    case "postponed":
      return "bg-slate-500/15 text-slate-200 ring-slate-500/35"
    case "sent_to_platforms":
    case "approved_by_platforms":
      return "bg-sky-500/15 text-sky-100 ring-sky-500/35"
    default:
      return "bg-muted/60 text-muted-foreground ring-border"
  }
}
type TrackListSortField = "releaseDate" | "createdAt"
const EMPTY_TRACKS_STATS: AdminTracksStats = {
  total: 0,
  byStatus: {
    draft: 0,
    upload_pending: 0,
    on_moderation: 0,
    sent_to_platforms: 0,
    approved_by_platforms: 0,
    released: 0,
    rejected: 0,
    postponed: 0,
  },
    upcomingCount: 0,
    releasesTodayCount: 0,
    uploadDraftsCount: 0,
}
const UPLOAD_DRAFT_STATUS_OPTIONS: { value: UploadDraftStatus; label: string }[] = [
  { value: "collecting", label: "Сбор данных" },
  { value: "awaiting_payment", label: "Ожидает оплаты" },
  { value: "paid", label: "Оплачено" },
  { value: "finalized", label: "Финализирован" },
  { value: "expired", label: "Истёк" },
  { value: "cancelled", label: "Отменён" },
]
/** Сколько строк показывать в "Простом списке" до нажатия "Еще". */
const SIMPLE_LIST_PAGE_SIZE = 15
function publicationDate(track: Track): Date {
  const day = toReleaseDateYyyyMmDd(track.releaseDate)
  return (day && parseLocalDateFromYyyyMmDd(day)) || new Date(track.createdAt)
}
/** Порядок загрузки: раньше создан - выше в списке. */
function sortTracksByUploadOrder(tracks: Track[]): Track[] {
  return [...tracks].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  )
}
function ruTracksCountLabel(n: number): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return `${n} трек`
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return `${n} трека`
  return `${n} треков`
}
/** Первая буква имени артиста для алфавитного индекса (А-Я / A-Z / 0-9 / #). */
function getArtistIndexLetter(artistName: string): string {
  const trimmed = artistName.trim()
  if (!trimmed || trimmed === "Без имени артиста") return "#"
  const ch = trimmed.charAt(0).toLocaleUpperCase("ru-RU")
  if (ch === "Ё") return "Е"
  if (/[A-ZА-Я]/.test(ch)) return ch
  if (/[0-9]/.test(ch)) return "0-9"
  return "#"
}
function compareArtistIndexLetters(a: string, b: string): number {
  const rank = (letter: string) => {
    if (letter === "0-9") return 2
    if (letter === "#") return 3
    if (/[А-Я]/.test(letter)) return 0
    if (/[A-Z]/.test(letter)) return 1
    return 4
  }
  const ra = rank(a)
  const rb = rank(b)
  if (ra !== rb) return ra - rb
  return a.localeCompare(b, "ru")
}
export default function TracksPageClient() {
  const [tracks, setTracks] = useState<Track[]>([])
  const [tracksTotal, setTracksTotal] = useState(0)
  const [tracksTotalInDb, setTracksTotalInDb] = useState(0)
  const [albums, setAlbums] = useState<AdminAlbum[]>([])
  const [releaseTitlesById, setReleaseTitlesById] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null)
  const [lyricsExpanded, setLyricsExpanded] = useState(false)
  const [moderationHistoryExpanded, setModerationHistoryExpanded] = useState(false)
  const [trackEditorTab, setTrackEditorTab] = useState<
    "moderation" | "release" | "content" | "distribution" | "history"
  >("moderation")
  const [trackDraftBaseline, setTrackDraftBaseline] = useState("")
  const [uploadDraftStatusBaseline, setUploadDraftStatusBaseline] = useState<UploadDraftStatus | "">(
    ""
  )
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [trackToDelete, setTrackToDelete] = useState<Track | null>(null)
  const [deleteUploadDraftDialogOpen, setDeleteUploadDraftDialogOpen] = useState(false)
  const [uploadDraftToDelete, setUploadDraftToDelete] = useState<UploadDraft | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [viewFilter, setViewFilter] = useState<TracksViewFilter>({ type: "all" })
  const [tracksStats, setTracksStats] = useState<AdminTracksStats>(EMPTY_TRACKS_STATS)
  const [releaseDateFromDraft, setReleaseDateFromDraft] = useState("")
  const [releaseDateToDraft, setReleaseDateToDraft] = useState("")
  const [releaseDateFromApplied, setReleaseDateFromApplied] = useState("")
  const [releaseDateToApplied, setReleaseDateToApplied] = useState("")
  const [groupedLetter, setGroupedLetter] = useState<string | null>(null)
  const [selectedGroupedArtist, setSelectedGroupedArtist] = useState<string | null>(null)
  const [artistSearchQuery, setArtistSearchQuery] = useState("")
  const [simpleListSearchQuery, setSimpleListSearchQuery] = useState("")
  const [tracksTab, setTracksTab] = useState<"grouped" | "simple">("grouped")
  const [artistsIndex, setArtistsIndex] = useState<AdminArtistIndexItem[]>([])
  const [artistsIndexLoading, setArtistsIndexLoading] = useState(false)
  const [groupedArtistTracks, setGroupedArtistTracks] = useState<Track[] | null>(null)
  const [groupedArtistTracksLoading, setGroupedArtistTracksLoading] = useState(false)
  const [expandedAlbumIds, setExpandedAlbumIds] = useState<Set<string>>(() => new Set())
  const [trackListSortField, setTrackListSortField] = useState<TrackListSortField>("releaseDate")
  const [trackListSortDirection, setTrackListSortDirection] = useState<"asc" | "desc">("asc")
  const [simpleListVisibleCount, setSimpleListVisibleCount] = useState(SIMPLE_LIST_PAGE_SIZE)
  const [trackDraft, setTrackDraft] = useState<TrackDraft | null>(null)
  const [uploadDrafts, setUploadDrafts] = useState<UploadDraft[]>([])
  const [selectedUploadDraft, setSelectedUploadDraft] = useState<UploadDraft | null>(null)
  const [uploadDraftRowStatus, setUploadDraftRowStatus] = useState<UploadDraftStatus>("collecting")
  const [updatingDraftId, setUpdatingDraftId] = useState<string | null>(null)
  const [savingTrackId, setSavingTrackId] = useState<string | null>(null)
  const [finalizingDraftId, setFinalizingDraftId] = useState<string | null>(null)
  /** Позиции оплаченного пакета допов с загрузки (для баннера в карточке трека). */
  const [trackEditBundleAddons, setTrackEditBundleAddons] = useState<UploadAddonBundleItem[]>([])
  const [trackEditBundleAddonsFetched, setTrackEditBundleAddonsFetched] = useState(false)
  const [albumBulkOpen, setAlbumBulkOpen] = useState(false)
  const [albumBulkAlbumId, setAlbumBulkAlbumId] = useState<string | null>(null)
  const [albumBulkTrackCount, setAlbumBulkTrackCount] = useState(0)
  const [albumBulkUpc, setAlbumBulkUpc] = useState("")
  const [albumBulkCatalogNumber, setAlbumBulkCatalogNumber] = useState("")
  const [albumBulkPlatformLinks, setAlbumBulkPlatformLinks] = useState<PlatformLinks>({})
  const [albumBulkInitial, setAlbumBulkInitial] = useState<{
    upc?: string
    catalogNumber?: string
    links: PlatformLinks
    albumLink?: AdminAlbum["albumLink"]
  }>({ links: {} })
  const [albumBulkSaving, setAlbumBulkSaving] = useState(false)
  const [resolvingTrackLinks, setResolvingTrackLinks] = useState(false)
  const [resolvingAlbumLinks, setResolvingAlbumLinks] = useState(false)
  const [albumModOpen, setAlbumModOpen] = useState(false)
  const [albumModAlbumId, setAlbumModAlbumId] = useState<string | null>(null)
  const [albumModTrackCount, setAlbumModTrackCount] = useState(0)
  /** "__keep__" - не менять статус */
  const [albumModStatus, setAlbumModStatus] = useState<string>("__keep__")
  const [albumModNote, setAlbumModNote] = useState("")
  const [albumModSaving, setAlbumModSaving] = useState(false)
  const [albumModClearOpen, setAlbumModClearOpen] = useState(false)
  const [downloadingAlbumId, setDownloadingAlbumId] = useState<string | null>(null)
  const router = useRouter()
  const searchParams = useSearchParams()
  const userIdFilterRaw = searchParams.get("userId")?.trim() ?? ""
  const userIdFilterNorm = userIdFilterRaw ? userIdFilterRaw.toLowerCase() : ""
  const filterUserLabel = searchParams.get("label")?.trim() ?? ""
  const resetTrackListFilters = useCallback(() => {
    setViewFilter({ type: "all" })
    setReleaseDateFromDraft("")
    setReleaseDateToDraft("")
    setReleaseDateFromApplied("")
    setReleaseDateToApplied("")
    router.replace("/admin26081993/tracks")
  }, [router])
  const isUploadDraftsView = viewFilter.type === "upload_drafts"
  /** Фильтры применяются на сервере; локальный список уже отфильтрован. */
  const statusFilteredTracks = tracks
  const adminTracksQuery = useMemo((): Omit<AdminTracksListQuery, "limit" | "offset"> => {
    const base = {
      userId: userIdFilterNorm || undefined,
      releaseDateFrom: releaseDateFromApplied || undefined,
      releaseDateTo: releaseDateToApplied || undefined,
      sortField: trackListSortField,
      sortDirection: trackListSortDirection,
    }
    if (viewFilter.type === "releases_today") {
      return { ...base, status: "all", releasesTodayOnly: true }
    }
    if (viewFilter.type === "status") {
      return { ...base, status: viewFilter.status }
    }
    return { ...base, status: "all" }
  }, [
    userIdFilterNorm,
    viewFilter,
    releaseDateFromApplied,
    releaseDateToApplied,
    trackListSortField,
    trackListSortDirection,
  ])
  const refreshTracks = useCallback(async () => {
    try {
      const data = await fetchAdminTracksAllMatching(adminTracksQuery)
      setTracks(data.tracks)
      setTracksTotal(data.total)
      setTracksTotalInDb(data.totalInDatabase)
      setAlbums(
        data.albums.map((a) => ({
          id: a.id,
          title: a.title,
          artistName: a.artistName,
          albumLink: a.albumLink,
        }))
      )
      setReleaseTitlesById(data.releaseTitles ?? {})
      setUploadDrafts(data.uploadDrafts as UploadDraft[])
      setTracksStats(data.stats ?? EMPTY_TRACKS_STATS)
      setIsAuthenticated(true)
    } catch (err) {
      const status = (err as { status?: number }).status
      if (status === 401) setIsAuthenticated(false)
    }
  }, [adminTracksQuery])
  const trackAlbumTitleById = useMemo(() => {
    return albums.reduce<Record<string, string>>((acc, album) => {
      acc[album.id] = album.title
      return acc
    }, {})
  }, [albums])
  const trackListDisplayName = useCallback(
    (track: Track) =>
      resolveTrackDisplayName({
        trackName: track.trackName,
        artistName: track.artistName,
        releaseTitle: track.releaseId ? releaseTitlesById[track.releaseId] : undefined,
        albumId: track.albumId,
      }),
    [releaseTitlesById]
  )
  const trackEditorDirty = Boolean(
    trackDraft &&
      trackDraftBaseline &&
      (JSON.stringify(trackDraft) !== trackDraftBaseline ||
        (selectedUploadDraft != null && uploadDraftRowStatus !== uploadDraftStatusBaseline))
  )
  const moderationTabNeedsAttention = Boolean(
    trackDraft &&
      selectedTrack &&
      (trackDraft.status === "rejected" ||
        trackDraft.status === "postponed" ||
        trackDraft.status === "upload_pending") &&
      !trackDraft.moderationNote.trim()
  )
  const releaseTabNeedsAttention = Boolean(
    trackDraft?.transferFromOtherDistributor &&
      (!trackDraft.upc.trim() || !trackDraft.isrc.trim())
  )
  const simpleListSearchNorm = simpleListSearchQuery.trim().toLowerCase()
  const simpleListTracks = useMemo(() => {
    let list = [...statusFilteredTracks]
    if (simpleListSearchNorm) {
      list = list.filter((track) => {
        const albumTitle = track.albumId
          ? trackAlbumTitleById[track.albumId] ?? ""
          : ""
        const haystack = [
          track.artistName,
          trackListDisplayName(track),
          track.trackName,
          track.userId,
          track.isrc,
          track.upc,
          albumTitle,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
        return haystack.includes(simpleListSearchNorm)
      })
    }
    const getTrackDate = (track: Track) => {
      if (trackListSortField === "createdAt") return new Date(track.createdAt).getTime()
      return publicationDate(track).getTime()
    }
    list.sort((a, b) => {
      const aDate = getTrackDate(a)
      const bDate = getTrackDate(b)
      return trackListSortDirection === "asc" ? aDate - bDate : bDate - aDate
    })
    return list
  }, [
    statusFilteredTracks,
    trackListSortField,
    trackListSortDirection,
    simpleListSearchNorm,
    trackAlbumTitleById,
    trackListDisplayName,
  ])
  const simpleListTracksVisible = useMemo(
    () => simpleListTracks.slice(0, simpleListVisibleCount),
    [simpleListTracks, simpleListVisibleCount]
  )
  const simpleListHasMore = simpleListTracks.length > simpleListVisibleCount
  const artistsByLetter = useMemo(() => {
    const map = new Map<string, AdminArtistIndexItem[]>()
    for (const artist of artistsIndex) {
      const letter = getArtistIndexLetter(artist.name)
      const bucket = map.get(letter)
      if (bucket) bucket.push(artist)
      else map.set(letter, [artist])
    }
    for (const bucket of map.values()) {
      bucket.sort((a, b) => a.name.localeCompare(b.name, "ru"))
    }
    return map
  }, [artistsIndex])
  const availableArtistLetters = useMemo(
    () => [...artistsByLetter.keys()].sort(compareArtistIndexLetters),
    [artistsByLetter]
  )
  const artistSearchNorm = artistSearchQuery.trim().toLowerCase()
  const artistSearchResults = useMemo(() => {
    if (!artistSearchNorm) return null
    return artistsIndex
      .filter((a) => a.name.toLowerCase().includes(artistSearchNorm))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"))
  }, [artistSearchNorm, artistsIndex])
  const selectedArtistTracks = useMemo(() => {
    if (!selectedGroupedArtist || !groupedArtistTracks) return null
    return [...groupedArtistTracks].sort((a, b) => {
      return publicationDate(a).getTime() - publicationDate(b).getTime()
    })
  }, [selectedGroupedArtist, groupedArtistTracks])
  const refreshArtistsIndex = useCallback(async () => {
    setArtistsIndexLoading(true)
    try {
      const artists = await fetchAdminArtistsIndex({
        userId: adminTracksQuery.userId,
        status: adminTracksQuery.status,
        releaseDateFrom: adminTracksQuery.releaseDateFrom,
        releaseDateTo: adminTracksQuery.releaseDateTo,
        upcomingOnly: adminTracksQuery.upcomingOnly,
        releasesTodayOnly: adminTracksQuery.releasesTodayOnly,
      })
      setArtistsIndex(artists)
    } catch (err) {
      const status = (err as { status?: number }).status
      if (status === 401) setIsAuthenticated(false)
      else toast.error("Не удалось загрузить список артистов")
    } finally {
      setArtistsIndexLoading(false)
    }
  }, [adminTracksQuery])
  const refreshGroupedArtistTracks = useCallback(
    async (artistName: string) => {
      setGroupedArtistTracksLoading(true)
      try {
        const list = await fetchAdminTracksForArtist({
          ...adminTracksQuery,
          artistName,
        })
        setGroupedArtistTracks(list)
      } catch (err) {
        const status = (err as { status?: number }).status
        if (status === 401) setIsAuthenticated(false)
        else toast.error("Не удалось загрузить треки артиста")
        setGroupedArtistTracks([])
      } finally {
        setGroupedArtistTracksLoading(false)
      }
    },
    [adminTracksQuery]
  )
  useEffect(() => {
    setSimpleListVisibleCount(SIMPLE_LIST_PAGE_SIZE)
    setGroupedLetter(null)
    setSelectedGroupedArtist(null)
    setArtistSearchQuery("")
    setSimpleListSearchQuery("")
    setGroupedArtistTracks(null)
  }, [adminTracksQuery])
  useEffect(() => {
    setSimpleListVisibleCount(SIMPLE_LIST_PAGE_SIZE)
  }, [simpleListSearchNorm])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      await refreshTracks()
      if (!cancelled) setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [refreshTracks])
  useEffect(() => {
    let cancelled = false
    void (async () => {
      if (cancelled) return
      await refreshArtistsIndex()
    })()
    return () => {
      cancelled = true
    }
  }, [refreshArtistsIndex])
  useEffect(() => {
    if (!selectedGroupedArtist) {
      setGroupedArtistTracks(null)
      setExpandedAlbumIds(new Set())
      return
    }
    let cancelled = false
    void (async () => {
      if (cancelled) return
      setExpandedAlbumIds(new Set())
      await refreshGroupedArtistTracks(selectedGroupedArtist)
    })()
    return () => {
      cancelled = true
    }
  }, [selectedGroupedArtist, refreshGroupedArtistTracks])
  const displayUploadDrafts = useMemo(() => {
    let list = uploadDrafts
    if (userIdFilterNorm) {
      list = list.filter((d) => d.userId.toLowerCase() === userIdFilterNorm)
    }
    const tier = (s: string) => {
      if (s === "collecting" || s === "awaiting_payment" || s === "paid") return 0
      if (s === "expired" || s === "cancelled") return 1
      return 2
    }
    return [...list].sort((a, b) => {
      const ta = tier(a.status)
      const tb = tier(b.status)
      if (ta !== tb) return ta - tb
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    })
  }, [uploadDrafts, userIdFilterNorm])
  const hasViewContent = isUploadDraftsView
    ? displayUploadDrafts.length > 0
    : tracksTotal > 0
  const addonTrackId = selectedTrack?.id
  useEffect(() => {
    if (!addonTrackId) {
      setTrackEditBundleAddons([])
      setTrackEditBundleAddonsFetched(false)
      return
    }
    setTrackEditBundleAddons([])
    setTrackEditBundleAddonsFetched(false)
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(
          `/api/admin/tracks/${encodeURIComponent(addonTrackId)}/ordered-addons`,
          { credentials: "include" }
        )
        const data = (await res.json().catch(() => ({}))) as { bundleItems?: UploadAddonBundleItem[] }
        if (!cancelled) {
          setTrackEditBundleAddons(res.ok ? (data.bundleItems ?? []) : [])
          setTrackEditBundleAddonsFetched(true)
        }
      } catch {
        if (!cancelled) {
          setTrackEditBundleAddons([])
          setTrackEditBundleAddonsFetched(true)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [addonTrackId])
  const loadTracks = async () => {
    await refreshTracks()
    await refreshArtistsIndex()
    if (selectedGroupedArtist) {
      await refreshGroupedArtistTracks(selectedGroupedArtist)
    }
  }
  useEffect(() => {
    if (!userIdFilterNorm) return
    if (artistsIndex.length === 0) return
    if (selectedGroupedArtist) return
    const first = [...artistsIndex].sort((a, b) => a.name.localeCompare(b.name, "ru"))[0]
    if (!first) return
    setArtistSearchQuery("")
    setGroupedLetter(getArtistIndexLetter(first.name))
    setSelectedGroupedArtist(first.name)
  }, [userIdFilterNorm, artistsIndex, selectedGroupedArtist])
  const handleStatusChange = async (trackId: string, status: TrackStatus) => {
    setUpdatingId(trackId)
    try {
      const response = await fetch(`/api/admin/tracks/${trackId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
        credentials: "include",
      })
      if (response.ok) {
        toast.success("Статус обновлён")
        loadTracks()
      } else {
        toast.error("Не удалось обновить статус")
      }
    } catch (error) {
      toast.error("Ошибка при обновлении")
    } finally {
      setUpdatingId(null)
    }
  }
  const closeTrackEditor = () => {
    setSelectedTrack(null)
    setSelectedUploadDraft(null)
    setTrackDraft(null)
    setTrackDraftBaseline("")
    setUploadDraftStatusBaseline("")
    setTrackEditorTab("moderation")
    setLyricsExpanded(false)
    setModerationHistoryExpanded(false)
  }
  const handleViewDetails = (track: Track) => {
    setSelectedUploadDraft(null)
    setSelectedTrack(track)
    const draft = trackToDraft(track)
    setTrackDraft(draft)
    setTrackDraftBaseline(JSON.stringify(draft))
    setUploadDraftStatusBaseline("")
    setTrackEditorTab("moderation")
    setLyricsExpanded(false)
    void (async () => {
      try {
        const res = await fetch(`/api/admin/tracks/${encodeURIComponent(track.id)}`, {
          credentials: "include",
        })
        if (!res.ok) return
        const data = (await res.json()) as { track?: Track }
        if (!data.track) return
        setSelectedTrack(data.track)
        const next = trackToDraft(data.track)
        setTrackDraft(next)
        setTrackDraftBaseline(JSON.stringify(next))
      } catch {
        /* ignore */
      }
    })()
  }
  const handleViewUploadDraft = (draft: UploadDraft) => {
    setSelectedTrack(null)
    setSelectedUploadDraft(draft)
    setUploadDraftRowStatus(draft.status)
    setUploadDraftStatusBaseline(draft.status)
    const next = uploadDraftToTrackDraft(draft)
    setTrackDraft(next)
    setTrackDraftBaseline(JSON.stringify(next))
    setTrackEditorTab("moderation")
    setLyricsExpanded(false)
  }
  const handleUploadDraftStatusChange = async (draftId: string, status: UploadDraftStatus) => {
    setUpdatingDraftId(draftId)
    try {
      const response = await fetch(`/api/admin/upload-drafts/${encodeURIComponent(draftId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
        credentials: "include",
      })
      if (response.ok) {
        toast.success("Статус черновика обновлён")
        loadTracks()
      } else {
        toast.error("Не удалось обновить статус черновика")
      }
    } catch {
      toast.error("Ошибка при обновлении")
    } finally {
      setUpdatingDraftId(null)
    }
  }
  const handleFinalizeUploadDraft = async () => {
    if (!selectedUploadDraft || !trackDraft) return
    const tn = trackDraft.trackName.trim()
    const an = trackDraft.artistName.trim()
    if (!tn || !an) {
      toast.error("Укажите название трека и исполнителя")
      return
    }
    const xferErr = transferDistributorValidationError(trackDraft)
    if (xferErr) {
      toast.error(xferErr)
      return
    }
    if (selectedUploadDraft.status === "finalized") {
      toast.error("Черновик уже финализирован")
      return
    }
    setFinalizingDraftId(selectedUploadDraft.id)
    try {
      const payload = buildUploadDraftPayloadFromEditor(selectedUploadDraft, trackDraft)
      const response = await fetch(
        `/api/admin/upload-drafts/${encodeURIComponent(selectedUploadDraft.id)}/finalize`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ payload }),
        }
      )
      if (response.ok) {
        toast.success("Трек создан и отправлен на модерацию")
        closeTrackEditor()
        loadTracks()
      } else {
        const err = await response.json().catch(() => ({}))
        toast.error((err as { error?: string }).error ?? "Не удалось финализировать черновик")
      }
    } catch {
      toast.error("Ошибка при финализации")
    } finally {
      setFinalizingDraftId(null)
    }
  }
  const handleSaveUploadDraft = async () => {
    if (!selectedUploadDraft || !trackDraft) return
    const tn = trackDraft.trackName.trim()
    const an = trackDraft.artistName.trim()
    if (!tn || !an) {
      toast.error("Укажите название трека и исполнителя")
      return
    }
    const xferSaveErr = transferDistributorValidationError(trackDraft)
    if (xferSaveErr) {
      toast.error(xferSaveErr)
      return
    }
    setSavingTrackId(selectedUploadDraft.id)
    try {
      const payload = buildUploadDraftPayloadFromEditor(selectedUploadDraft, trackDraft)
      const response = await fetch(
        `/api/admin/upload-drafts/${encodeURIComponent(selectedUploadDraft.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ payload, status: uploadDraftRowStatus }),
          credentials: "include",
        }
      )
      if (response.ok) {
        toast.success("Черновик сохранён")
        const data = (await response.json()) as { draft?: UploadDraft }
        if (data.draft) {
          setSelectedUploadDraft(data.draft)
          setUploadDraftRowStatus(data.draft.status)
          setUploadDraftStatusBaseline(data.draft.status)
          const next = uploadDraftToTrackDraft(data.draft)
          setTrackDraft(next)
          setTrackDraftBaseline(JSON.stringify(next))
        }
        loadTracks()
      } else {
        const err = await response.json().catch(() => ({}))
        toast.error((err as { error?: string }).error ?? "Не удалось сохранить черновик")
      }
    } catch {
      toast.error("Ошибка при сохранении")
    } finally {
      setSavingTrackId(null)
    }
  }
  const handleDownloadUploadDraftAudio = async (
    draftId: string,
    trackName: string,
    artistName?: string
  ) => {
    try {
      const response = await fetch(
        `/api/admin/upload-drafts/${encodeURIComponent(draftId)}/audio?download=1`,
        {
          credentials: "include",
        }
      )
      if (!response.ok) {
        toast.error("Не удалось скачать аудио черновика")
        return
      }
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${safeFilename(artistName ?? "")} - ${safeFilename(trackName)}.wav`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
      toast.success("Аудио скачано")
    } catch {
      toast.error("Ошибка при скачивании")
    }
  }
  const handleDownloadUploadDraftCover = async (
    draftId: string,
    trackName: string,
    artistName?: string
  ) => {
    try {
      const response = await fetch(`/api/admin/upload-drafts/${encodeURIComponent(draftId)}/cover`, {
        credentials: "include",
      })
      if (!response.ok) {
        toast.error("Не удалось скачать обложку черновика")
        return
      }
      const ext = response.headers.get("content-type")?.includes("png") ? "png" : "jpg"
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${safeFilename(artistName ?? "")} - ${safeFilename(trackName)}.${ext}`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
      toast.success("Обложка скачана")
    } catch {
      toast.error("Ошибка при скачивании")
    }
  }
  const handleSaveTrackCard = async () => {
    if (!selectedTrack || !trackDraft) return
    const tn = trackDraft.trackName.trim()
    const an = trackDraft.artistName.trim()
    const ownerEmail = trackDraft.userId.trim()
    if (!tn || !an) {
      toast.error("Укажите название трека и исполнителя")
      return
    }
    if (!ownerEmail) {
      toast.error("Укажите email пользователя-владельца трека")
      return
    }
    const xferTrackErr = transferDistributorValidationError(trackDraft)
    if (xferTrackErr) {
      toast.error(xferTrackErr)
      return
    }
    setSavingTrackId(selectedTrack.id)
    try {
      const body = {
        trackName: tn,
        artistName: an,
        labelName: trackDraft.labelName.trim() || DEFAULT_RELEASE_LABEL_NAME,
        userId: ownerEmail,
        genre: trackDraft.genre.trim() || "Other",
        mood: trackDraft.mood.trim() === "" ? null : trackDraft.mood,
        shortDescription: trackDraft.shortDescription,
        lyricsText: trackDraft.lyricsText,
        musicAuthor: trackDraft.musicAuthor,
        lyricsAuthor: trackDraft.lyricsAuthor,
        backingAuthor: trackDraft.backingAuthor,
        tiktokSoundStartSec: trackDraft.tiktokSoundStartSec,
        musicRights: trackDraft.musicRights,
        musicAiService: trackDraft.musicAiService,
        lyricsRights: trackDraft.lyricsRights,
        performanceRights: trackDraft.performanceRights,
        isInstrumental: trackDraft.isInstrumental,
        status: trackDraft.status,
        ...buildTrackReleaseDatePatch(selectedTrack.releaseDate, trackDraft.releaseDate),
        streamingScope: trackDraft.streamingScope,
        catalogNumber: trackDraft.catalogNumber.trim() || null,
        upc: trackDraft.upc.trim() || null,
        isrc: trackDraft.isrc.trim() || null,
        transferFromOtherDistributor: trackDraft.transferFromOtherDistributor,
        previousDistributor: trackDraft.transferFromOtherDistributor
          ? trackDraft.previousDistributor.trim() || null
          : null,
        originalReleaseDate: trackDraft.transferFromOtherDistributor
          ? trackDraft.originalReleaseDate.trim() || null
          : null,
        moderationNote: trackDraft.moderationNote.trim() || null,
        aiAnalysisText: trackDraft.aiAnalysisText.trim() || null,
        albumId: trackDraft.albumId === "__none__" ? null : trackDraft.albumId,
        platformLinks: trackDraft.platformLinks,
        smartlinkSlug: trackDraft.smartlinkSlug.trim() || null,
      }
      const response = await fetch(`/api/admin/tracks/${selectedTrack.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        credentials: "include",
      })
      if (response.ok) {
        toast.success("Трек сохранён")
        const data = await response.json()
        if (data.track) {
          setSelectedTrack(data.track)
          const next = trackToDraft(data.track)
          setTrackDraft(next)
          setTrackDraftBaseline(JSON.stringify(next))
        }
        loadTracks()
      } else {
        const data = await response.json().catch(() => ({}))
        toast.error(data.error ?? "Не удалось сохранить трек")
      }
    } catch {
      toast.error("Ошибка при сохранении")
    } finally {
      setSavingTrackId(null)
    }
  }
  const getSmartlinkUrl = (slug: string) => smartlinkPublicUrl(slug)
  const handleCopySmartlink = (slug: string) => {
    const url = getSmartlinkUrl(slug)
    void navigator.clipboard.writeText(url).then(() => {
      toast.success("Ссылка скопирована")
    })
  }
  const handleOpenSmartlink = (track: Track) => {
    const slug = track.smartlinkSlug?.trim()
    if (!slug) {
      toast.error("У трека нет смартлинка")
      return
    }
    window.open(getSmartlinkUrl(slug), "_blank", "noopener,noreferrer")
  }
  const handleOpenCabinetUser = async (userId: string | null | undefined) => {
    const key = userId?.trim()
    if (!key) {
      toast.error("У трека нет пользователя")
      return
    }
    // В tracks.user_id часто email; путь с @/.com ломает роут - сначала резолвим UUID.
    try {
      const qs = key.includes("@")
        ? `email=${encodeURIComponent(key)}`
        : `id=${encodeURIComponent(key)}`
      const res = await fetch(`/api/admin/cabinet-users/resolve?${qs}`, {
        credentials: "include",
      })
      const data = (await res.json().catch(() => ({}))) as {
        id?: string
        error?: string
      }
      if (!res.ok || !data.id) {
        toast.error(typeof data.error === "string" ? data.error : "Пользователь не найден")
        return
      }
      window.open(
        `/admin26081993/cabinet-users/${encodeURIComponent(data.id)}`,
        "_blank",
        "noopener,noreferrer"
      )
    } catch {
      toast.error("Не удалось открыть карточку пользователя")
    }
  }
  const resolveLinksByUpc = async (upc: string): Promise<PlatformLinks | null> => {
    const trimmed = upc.trim()
    if (!trimmed) {
      toast.error("Сначала укажите UPC")
      return null
    }
    const response = await fetch("/api/admin/platform-links/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ upc: trimmed }),
      credentials: "include",
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      toast.error(
        typeof data.error === "string" ? data.error : "Не удалось подтянуть ссылки"
      )
      return null
    }
    const links = (data.links ?? {}) as PlatformLinks
    const count = Object.values(links).filter(
      (v) => typeof v === "string" && v.trim().length > 0
    ).length
    const hints = Array.isArray(data.errors)
      ? (data.errors as string[]).filter(
          (e) =>
            typeof e === "string" &&
            (e.includes("Spotify") || e.includes("YouTube") || e.includes("SPOTIFY"))
        )
      : []
    if (hints.length) {
      toast.success(`Найдено ссылок: ${count}`, { description: hints[0] })
    } else {
      toast.success(`Найдено ссылок: ${count}`)
    }
    return links
  }
  const handleResolveTrackPlatformLinks = async () => {
    if (!trackDraft) return
    setResolvingTrackLinks(true)
    try {
      const links = await resolveLinksByUpc(trackDraft.upc)
      if (!links) return
      setTrackDraft((d) =>
        d
          ? {
              ...d,
              platformLinks: {
                ...d.platformLinks,
                ...links,
              },
            }
          : d
      )
    } catch {
      toast.error("Ошибка при поиске ссылок")
    } finally {
      setResolvingTrackLinks(false)
    }
  }
  const handleResolveAlbumBulkPlatformLinks = async () => {
    setResolvingAlbumLinks(true)
    try {
      const links = await resolveLinksByUpc(albumBulkUpc)
      if (!links) return
      // Пока шёл поиск, могли открыть другой альбом или вручную отредактировать ссылки.
      setAlbumBulkPlatformLinks((prev) =>
        prev === albumBulkPlatformLinks ? { ...prev, ...normalizePlatformLinks(links) } : prev
      )
    } catch {
      toast.error("Ошибка при поиске ссылок")
    } finally {
      setResolvingAlbumLinks(false)
    }
  }
  const openAlbumBulkDialog = (albumId: string, albumTracks: Track[]) => {
    const shared = (key: "upc" | "catalogNumber") => {
      const first = albumTracks[0]?.[key]?.trim() ?? ""
      return albumTracks.every((track) => (track[key]?.trim() ?? "") === first) ? first : undefined
    }
    const albumLink = albums.find(album => album.id === albumId)?.albumLink
    const initial = {
      upc: shared("upc"),
      catalogNumber: shared("catalogNumber"),
      albumLink,
      links: sharedAlbumPlatformLinks(albumLink ? [...albumTracks, albumLink] : albumTracks),
    }
    setAlbumBulkAlbumId(albumId)
    setAlbumBulkTrackCount(albumTracks.length)
    setAlbumBulkInitial(initial)
    setAlbumBulkUpc(initial.upc ?? "")
    setAlbumBulkCatalogNumber(initial.catalogNumber ?? "")
    setAlbumBulkPlatformLinks(initial.links)
    setAlbumBulkOpen(true)
  }
  const openAlbumModDialog = (albumId: string, albumTracks: Track[]) => {
    setAlbumModAlbumId(albumId)
    setAlbumModTrackCount(albumTracks.length)
    setAlbumModStatus("__keep__")
    setAlbumModNote("")
    setAlbumModOpen(true)
  }
  const handleAlbumModSave = async () => {
    if (!albumModAlbumId) return
    const body: { status?: TrackStatus; moderationNote?: string } = {}
    if (albumModStatus !== "__keep__") body.status = albumModStatus as TrackStatus
    const noteTrim = albumModNote.trim()
    if (noteTrim) body.moderationNote = noteTrim
    if (Object.keys(body).length === 0) {
      toast.error("Выберите новый статус и/или введите комментарий модерации")
      return
    }
    setAlbumModSaving(true)
    try {
      const response = await fetch(`/api/admin/albums/${albumModAlbumId}/tracks-bulk`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        credentials: "include",
      })
      if (response.ok) {
        const data = await response.json()
        toast.success(`Обновлено треков: ${data.updated ?? 0}`)
        setAlbumModOpen(false)
        loadTracks()
      } else {
        const data = await response.json().catch(() => ({}))
        toast.error(data.error ?? "Не удалось обновить треки альбома")
      }
    } catch {
      toast.error("Ошибка при сохранении")
    } finally {
      setAlbumModSaving(false)
    }
  }
  const handleAlbumModClearComments = async () => {
    if (!albumModAlbumId) return
    setAlbumModSaving(true)
    try {
      const response = await fetch(`/api/admin/albums/${albumModAlbumId}/tracks-bulk`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moderationNote: null }),
        credentials: "include",
      })
      if (response.ok) {
        const data = await response.json()
        toast.success(`Комментарии очищены у треков: ${data.updated ?? 0}`)
        setAlbumModClearOpen(false)
        setAlbumModOpen(false)
        setAlbumModNote("")
        loadTracks()
      } else {
        const data = await response.json().catch(() => ({}))
        toast.error(data.error ?? "Не удалось очистить комментарии")
      }
    } catch {
      toast.error("Ошибка при очистке комментариев")
    } finally {
      setAlbumModSaving(false)
    }
  }
  const handleAlbumBulkSave = async () => {
    if (!albumBulkAlbumId) return
    const body: { catalogNumber?: string | null; upc?: string | null; platformLinks?: PlatformLinks } = {}
    const links = changedAlbumPlatformLinks(albumBulkInitial.links, albumBulkPlatformLinks)
    if (Object.keys(links).length) body.platformLinks = links
    const catalogNumber = albumBulkCatalogNumber.trim()
    const upc = albumBulkUpc.trim()
    if (catalogNumber !== (albumBulkInitial.catalogNumber ?? "")) body.catalogNumber = catalogNumber || null
    if (upc !== (albumBulkInitial.upc ?? "")) body.upc = upc || null
    if (!Object.keys(body).length) {
      toast.error("Измените артикул, UPC или ссылки на платформы")
      return
    }
    setAlbumBulkSaving(true)
    try {
      const response = await fetch(`/api/admin/albums/${albumBulkAlbumId}/tracks-bulk`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        credentials: "include",
      })
      if (response.ok) {
        const data = await response.json()
        toast.success(`Обновлено треков: ${data.updated ?? 0}`)
        setAlbumBulkOpen(false)
        loadTracks()
      } else {
        const data = await response.json().catch(() => ({}))
        toast.error(data.error ?? "Не удалось обновить треки альбома")
      }
    } catch {
      toast.error("Ошибка при сохранении")
    } finally {
      setAlbumBulkSaving(false)
    }
  }
  const groupTracksByAlbum = (artistTracks: Track[]) => {
    const byAlbum = artistTracks.reduce<{ albumId: string | null; tracks: Track[] }[]>((acc, track) => {
      const aid = track.albumId ?? null
      const existing = acc.find((g) => g.albumId === aid)
      if (existing) existing.tracks.push(track)
      else acc.push({ albumId: aid, tracks: [track] })
      return acc
    }, [])
    return byAlbum
  }
  const safeFilename = (s: string) => (s ?? "").replace(/[/\\:*?"<>|]/g, "_").trim() || "track"
  const handleDownloadTrack = async (
    trackId: string,
    trackName: string,
    artistName?: string
  ) => {
    try {
      const response = await fetch(`/api/admin/uploads/audio/${trackId}`, {
        credentials: "include",
      })
      if (!response.ok) {
        toast.error("Не удалось скачать трек")
        return
      }
      const contentDisposition = response.headers.get("Content-Disposition")
      let filename = `${safeFilename(artistName ?? "")} - ${safeFilename(trackName)}.wav`
      if (contentDisposition) {
        const filenameMatch = contentDisposition.match(/filename="?([^"]+)"?/i)
        if (filenameMatch && filenameMatch[1]) {
          filename = filenameMatch[1]
        }
      }
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
      toast.success("Трек скачан")
    } catch (error) {
      toast.error("Ошибка при скачивании трека")
    }
  }
  const handleDownloadAllAlbumTracks = async (orderedTracks: Track[]) => {
    if (orderedTracks.length === 0) return
    const albumId = orderedTracks[0]?.albumId
    if (!albumId) return
    setDownloadingAlbumId(albumId)
    let ok = 0
    try {
      for (const t of orderedTracks) {
        try {
          const response = await fetch(`/api/admin/uploads/audio/${t.id}`, {
            credentials: "include",
          })
          if (!response.ok) {
            toast.error(`Не удалось скачать: ${t.trackName}`)
            continue
          }
          const contentDisposition = response.headers.get("Content-Disposition")
          let filename = `${safeFilename(t.artistName)} - ${safeFilename(t.trackName)}.wav`
          if (contentDisposition) {
            const filenameMatch = contentDisposition.match(/filename="?([^"]+)"?/i)
            if (filenameMatch?.[1]) filename = filenameMatch[1]
          }
          const blob = await response.blob()
          const url = window.URL.createObjectURL(blob)
          const a = document.createElement("a")
          a.href = url
          a.download = filename
          document.body.appendChild(a)
          a.click()
          window.URL.revokeObjectURL(url)
          document.body.removeChild(a)
          ok++
          await new Promise((r) => setTimeout(r, 280))
        } catch {
          toast.error(`Ошибка при скачивании: ${t.trackName}`)
        }
      }
      if (ok === orderedTracks.length) {
        toast.success(`Скачано треков: ${ok}`)
      } else if (ok > 0) {
        toast.success(`Скачано: ${ok} из ${orderedTracks.length}`)
      } else {
        toast.error("Не удалось скачать аудио альбома")
      }
    } finally {
      setDownloadingAlbumId(null)
    }
  }
  const handleDownloadCover = async (
    trackId: string,
    trackName: string,
    artistName?: string
  ) => {
    try {
      const response = await fetch(`/api/admin/uploads/cover/${trackId}`, {
        credentials: "include",
      })
      if (!response.ok) {
        toast.error("Не удалось скачать обложку")
        return
      }
      const ext = response.headers.get("content-type")?.includes("png") ? "png" : "jpg"
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${safeFilename(artistName ?? "")} - ${safeFilename(trackName)}.${ext}`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
      toast.success("Обложка скачана")
    } catch (error) {
      toast.error("Ошибка при скачивании обложки")
    }
  }
  const handleCopyLyrics = async (track: Track) => {
    const text = track.lyricsText?.trim() ?? ""
    if (!text) {
      toast.error(
        track.isInstrumental ? "Инструментал - текста нет" : "Текст песни не заполнен"
      )
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      toast.success("Текст песни скопирован")
    } catch {
      toast.error("Не удалось скопировать текст")
    }
  }
  const media = useTrackMediaUploads({
    selectedTrack,
    setSelectedTrack,
    selectedUploadDraft,
    setSelectedUploadDraft,
    setTrackDraft,
    loadTracks,
  })
  const { coverRefreshKey, uploadingDraftCoverId, uploadingDraftAudioId } = media

  const saveDisabled =
    savingTrackId === (selectedTrack?.id ?? selectedUploadDraft?.id ?? "") ||
    finalizingDraftId === selectedUploadDraft?.id ||
    uploadingDraftCoverId === selectedUploadDraft?.id ||
    uploadingDraftAudioId === selectedUploadDraft?.id

  const saveByShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return
    if (!trackDraft || !(selectedTrack || selectedUploadDraft)) return
    event.preventDefault()
    if (event.repeat || saveDisabled) return
    if (selectedTrack) void handleSaveTrackCard()
    else void handleSaveUploadDraft()
  })

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => saveByShortcut(event)
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const handleDeleteClick = (track: Track) => {
    setTrackToDelete(track)
    setDeleteDialogOpen(true)
  }
  const handleDeleteConfirm = async () => {
    if (!trackToDelete) return
    setDeletingId(trackToDelete.id)
    try {
      const response = await fetch(`/api/admin/tracks/${trackToDelete.id}`, {
        method: "DELETE",
        credentials: "include",
      })
      if (response.ok) {
        toast.success("Трек удалён")
        setDeleteDialogOpen(false)
        setTrackToDelete(null)
        loadTracks()
      } else {
        toast.error("Не удалось удалить трек")
      }
    } catch (error) {
      toast.error("Ошибка при удалении трека")
    } finally {
      setDeletingId(null)
    }
  }
  const handleUploadDraftDeleteClick = (draft: UploadDraft) => {
    setUploadDraftToDelete(draft)
    setDeleteUploadDraftDialogOpen(true)
  }
  const handleUploadDraftDeleteConfirm = async () => {
    if (!uploadDraftToDelete) return
    setDeletingId(uploadDraftToDelete.id)
    try {
      const response = await fetch(
        `/api/admin/upload-drafts/${encodeURIComponent(uploadDraftToDelete.id)}`,
        {
          method: "DELETE",
          credentials: "include",
        }
      )
      if (response.ok) {
        toast.success("Черновик удалён")
        setDeleteUploadDraftDialogOpen(false)
        setUploadDraftToDelete(null)
        if (selectedUploadDraft?.id === uploadDraftToDelete.id) {
          closeTrackEditor()
        }
        loadTracks()
      } else {
        toast.error("Не удалось удалить черновик")
      }
    } catch {
      toast.error("Ошибка при удалении черновика")
    } finally {
      setDeletingId(null)
    }
  }

  const renderSelectedArtistTracksPanel = () => {
    if (!selectedGroupedArtist) return null
    return (
      <div className="rounded-md border border-primary/40 bg-muted/20 p-3 space-y-4 mt-1">
        <p className="text-sm text-muted-foreground">
          {groupedArtistTracksLoading
            ? "Загрузка треков…"
            : selectedArtistTracks
              ? ruTracksCountLabel(selectedArtistTracks.length)
              : "-"}
        </p>
                      {groupedArtistTracksLoading ? (
                        <p className="text-sm text-muted-foreground">Загрузка…</p>
                      ) : selectedArtistTracks && selectedArtistTracks.length > 0 ? (
                      groupTracksByAlbum(selectedArtistTracks).map(({ albumId, tracks: albumTracks }) => {
                        const orderedAlbumTracks = sortTracksByUploadOrder(albumTracks)
                        const albumTitle =
                          albumId != null
                            ? albums.find((a) => a.id === albumId)?.title ?? null
                            : null
                        const albumExpanded = albumId == null || expandedAlbumIds.has(albumId)
                        return (
                          <div key={albumId ?? "no-album"} className="space-y-2">
                            {albumId ? (
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b pb-2">
                                <button
                                  type="button"
                                  className="text-left text-sm text-muted-foreground hover:text-foreground transition-colors"
                                  onClick={() =>
                                    setExpandedAlbumIds((prev) => {
                                      const next = new Set(prev)
                                      if (next.has(albumId)) next.delete(albumId)
                                      else next.add(albumId)
                                      return next
                                    })
                                  }
                                >
                                  <span className="inline-flex items-center gap-1">
                                    {albumExpanded ? (
                                      <ChevronUp className="h-4 w-4 shrink-0" />
                                    ) : (
                                      <ChevronDown className="h-4 w-4 shrink-0" />
                                    )}
                                    Альбом
                                    {albumTitle ? (
                                      <>
                                        {" "}
                                        <span className="font-medium text-foreground">
                                          "{albumTitle}"
                                        </span>
                                      </>
                                    ) : null}
                                    <span className="text-muted-foreground">
                                      {" "}
                                      · {ruTracksCountLabel(orderedAlbumTracks.length)}
                                    </span>
                                    <span className="text-xs">
                                      {albumExpanded ? "· свернуть" : "· открыть"}
                                    </span>
                                  </span>
                                </button>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <Button
                                    size="icon"
                                    variant="secondary"
                                    className="h-8 w-8"
                                    disabled={downloadingAlbumId === albumId}
                                    title="Скачать все треки"
                                    aria-label="Скачать все треки"
                                    onClick={() =>
                                      void handleDownloadAllAlbumTracks(orderedAlbumTracks)
                                    }
                                  >
                                    {downloadingAlbumId === albumId ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <Download className="h-4 w-4" />
                                    )}
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    className="h-8 w-8"
                                    title="Статус и комментарий"
                                    aria-label="Статус и комментарий"
                                    onClick={() =>
                                      openAlbumModDialog(albumId, orderedAlbumTracks)
                                    }
                                  >
                                    <MessageSquare className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    className="h-8 w-8"
                                    title="Артикул, UPC и ссылки"
                                    aria-label="Артикул, UPC и ссылки"
                                    onClick={() =>
                                      openAlbumBulkDialog(albumId, orderedAlbumTracks)
                                    }
                                  >
                                    <Tags className="h-4 w-4" />
                                  </Button>
                                </div>
                              </div>
                            ) : null}
                            {albumExpanded
                              ? orderedAlbumTracks.map((track, index) => (
                              <div
                                key={track.id}
                                role="button"
                                tabIndex={0}
                                className={cn(
                                  "flex cursor-pointer flex-col gap-2 rounded-md border p-3 transition-colors",
                                  selectedTrack?.id === track.id
                                    ? "border-primary/50 bg-primary/10"
                                    : "hover:border-border hover:bg-muted/40",
                                )}
                                onClick={() => handleViewDetails(track)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault()
                                    handleViewDetails(track)
                                  }
                                }}
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="flex items-start gap-3 min-w-0 flex-1">
                                    <span className="text-sm font-semibold mt-0.5 shrink-0">
                                      {index + 1}.
                                    </span>
                                    <div className="w-12 h-12 rounded overflow-hidden bg-muted shrink-0">
                                      {track.coverPath?.trim() ? (
                                        <img
                                          src={`/api/admin/uploads/cover/${track.id}`}
                                          alt={track.trackName}
                                          className="w-full h-full object-cover"
                                          onError={(e) => {
                                            ;(e.target as HTMLImageElement).style.display =
                                              "none"
                                          }}
                                        />
                                      ) : (
                                        <div className="w-full h-full flex items-center justify-center p-1 text-center text-[9px] text-muted-foreground leading-tight">
                                          {track.needsAiCover
                                            ? `ИИ ${AI_COVER_REQUEST_PRICE_RUB} руб.`
                                            : "Нет"}
                                        </div>
                                      )}
                                    </div>
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                      <p className="font-medium">{trackListDisplayName(track)}</p>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                                        <p className="break-all">Пользователь: {track.userId}</p>
                                        <p>Лейбл: {getReleaseLabelName(track.labelName)}</p>
                                        <p>Жанр: {track.genre}</p>
                                        <p>Настроение: {track.mood?.trim() || "-"}</p>
                                        <p>
                                          Автор слов:{" "}
                                          {track.isInstrumental
                                            ? "Инструментал"
                                            : track.lyricsAuthor?.trim() || "-"}
                                        </p>
                                        <p>Автор музыки: {track.musicAuthor?.trim() || "-"}</p>
                                        <p>Права на музыку: {track.musicRights?.trim() || "-"}</p>
                                        <p>
                                          Права на текст:{" "}
                                          {track.isInstrumental
                                            ? "Инструментал"
                                            : track.lyricsRights?.trim() || "-"}
                                        </p>
                                        <p>
                                          Права на исполнение:{" "}
                                          {track.performanceRights?.trim() || "-"}
                                        </p>
                                        {track.catalogNumber ? <p>Артикул: {track.catalogNumber}</p> : null}
                                        {track.isrc ? <p>ISRC: {track.isrc}</p> : null}
                                        {track.upc ? <p>UPC: {track.upc}</p> : null}
                                        <p>
                                          Дата публикации:{" "}
                                          {format(publicationDate(track), "d MMM yyyy", { locale: ru })}
                                        </p>
                                      </div>
                                    </div>
                                  </div>
                                  <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                                    <Select
                                      value={track.status}
                                      onValueChange={(v) =>
                                        handleStatusChange(track.id, v as TrackStatus)
                                      }
                                      disabled={updatingId === track.id}
                                    >
                                      <SelectTrigger className="w-[170px]">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {STATUS_OPTIONS.map((opt) => (
                                          <SelectItem key={opt.value} value={opt.value}>
                                            {opt.label}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                </div>
                                <TrackAudioPlayer inList src={`/api/admin/uploads/audio/${track.id}`} />
                                <div
                                  className="flex gap-2 flex-wrap"
                                  onClick={(e) => e.stopPropagation()}
                                  onKeyDown={(e) => e.stopPropagation()}
                                >
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    className="h-8 w-8"
                                    title="Скачать wav"
                                    aria-label="Скачать wav"
                                    onClick={() =>
                                      void handleDownloadTrack(
                                        track.id,
                                        track.trackName,
                                        track.artistName
                                      )
                                    }
                                  >
                                    <FileAudio className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    className="h-8 w-8"
                                    title="Скачать обложку"
                                    aria-label="Скачать обложку"
                                    disabled={!track.coverPath?.trim()}
                                    onClick={() =>
                                      void handleDownloadCover(
                                        track.id,
                                        track.trackName,
                                        track.artistName
                                      )
                                    }
                                  >
                                    <ImageIcon className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    className="h-8 w-8"
                                    title="Скопировать текст песни"
                                    aria-label="Скопировать текст песни"
                                    disabled={
                                      track.isInstrumental || !track.lyricsText?.trim()
                                    }
                                    onClick={() => void handleCopyLyrics(track)}
                                  >
                                    <FileText className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    className="h-8 w-8"
                                    title="Открыть смартлинк"
                                    aria-label="Открыть смартлинк"
                                    disabled={!track.smartlinkSlug?.trim()}
                                    onClick={() => handleOpenSmartlink(track)}
                                  >
                                    <Link2 className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    className="h-8 w-8"
                                    title="Карточка пользователя"
                                    aria-label="Карточка пользователя"
                                    disabled={!track.userId?.trim()}
                                    onClick={() => void handleOpenCabinetUser(track.userId)}
                                  >
                                    <Users className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    className="h-8 w-8"
                                    title="Подробнее"
                                    aria-label="Подробнее"
                                    onClick={() => handleViewDetails(track)}
                                  >
                                    <Eye className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="destructive"
                                    size="icon"
                                    className="h-8 w-8"
                                    title="Удалить"
                                    aria-label="Удалить"
                                    onClick={() => handleDeleteClick(track)}
                                    disabled={deletingId === track.id}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </div>
                            ))
                              : null}
                          </div>
                        )
                      })
                      ) : (
                        <p className="text-sm text-muted-foreground">Нет треков у этого артиста</p>
                      )}
                    
      </div>
    )
  }
  if (loading) {
    return (
      <div className="min-h-screen pt-4 flex items-center justify-center">
        <p>Загрузка...</p>
      </div>
    )
  }
  if (!isAuthenticated) {
    router.replace("/admin26081993")
    return null
  }
  return (
    <div className="flex min-h-screen flex-col bg-background pt-2 lg:h-[100dvh] lg:overflow-hidden">
      <div className="mx-auto flex w-full max-w-none flex-1 flex-col gap-2 px-4 pb-3 lg:min-h-0">
        <AdminSectionNav active="tracks" />
        {userIdFilterRaw ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border bg-muted/40 px-4 py-3 text-sm">
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">Фильтр по пользователю</span>
              {filterUserLabel ? (
                <>
                  {": "}
                  <span className="text-foreground">{filterUserLabel}</span>
                </>
              ) : null}
              <span className="block sm:inline sm:ml-1 mt-1 sm:mt-0 font-mono text-xs text-muted-foreground">
                {filterUserLabel ? "· " : ""}
                {userIdFilterRaw}
              </span>
              <span className="block sm:inline text-foreground sm:ml-2">
                - треков: {tracksTotal}
                {isUploadDraftsView && displayUploadDrafts.length > 0
                  ? ` · черновиков: ${displayUploadDrafts.length}`
                  : ""}
              </span>
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={resetTrackListFilters}
            >
              Показать всех
            </Button>
          </div>
        ) : null}
        {tracksTotalInDb === 0 && tracksStats.uploadDraftsCount === 0 ? (
          <div className="border rounded-lg p-12 text-center text-muted-foreground">
            Треков и активных черновиков загрузки пока нет
          </div>
        ) : (
          <>
            <div className="shrink-0 space-y-4">
              <AdminTracksStatsBar
                stats={tracksStats}
                viewFilter={viewFilter}
                onViewFilterChange={setViewFilter}
              />
              {!hasViewContent ? (
                <div className="border rounded-lg p-12 text-center space-y-3">
                  <p className="text-muted-foreground">
                    {userIdFilterRaw
                      ? "У выбранного пользователя нет записей по текущему фильтру."
                      : isUploadDraftsView
                        ? "Нет активных черновиков загрузки."
                        : viewFilter.type === "status" && viewFilter.status === "upload_pending"
                          ? "Нет треков в статусе 'Требуется доработка'. Заявки из формы загрузки - в блоке 'Черновики загрузки'."
                          : viewFilter.type === "releases_today"
                            ? "Нет треков с датой публикации на сегодня."
                            : "Нет треков по выбранным фильтрам (дата публикации / статус)."}
                  </p>
                  <Button type="button" variant="outline" onClick={resetTrackListFilters}>
                    Сбросить фильтры
                  </Button>
                </div>
              ) : !isUploadDraftsView ? (
                <div className="flex items-center gap-3 flex-wrap justify-between">
                  <div className="flex items-center gap-3 flex-wrap min-w-0 flex-1">
                    <div className="inline-flex h-9 items-center justify-center rounded-lg bg-muted p-1 text-muted-foreground">
                      <button
                        type="button"
                        onClick={() => setTracksTab("grouped")}
                        className={cn(
                          "inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium transition-all",
                          tracksTab === "grouped"
                            ? "bg-background text-foreground shadow-sm"
                            : "hover:text-foreground"
                        )}
                      >
                        Группировка по артистам
                      </button>
                      <button
                        type="button"
                        onClick={() => setTracksTab("simple")}
                        className={cn(
                          "inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium transition-all",
                          tracksTab === "simple"
                            ? "bg-background text-foreground shadow-sm"
                            : "hover:text-foreground"
                        )}
                      >
                        Простой список
                      </button>
                    </div>
                    {tracksTab === "grouped" ? (
                      <div className="relative min-w-[200px] flex-1 max-w-md">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                        <Input
                          value={artistSearchQuery}
                          onChange={(e) => {
                            setArtistSearchQuery(e.target.value)
                            setSelectedGroupedArtist(null)
                          }}
                          placeholder="Поиск по имени артиста…"
                          className="pl-9 h-9"
                        />
                      </div>
                    ) : (
                      <div className="relative min-w-[200px] flex-1 max-w-md">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                        <Input
                          value={simpleListSearchQuery}
                          onChange={(e) => setSimpleListSearchQuery(e.target.value)}
                          placeholder="Поиск: артист, трек, альбом, ISRC, UPC…"
                          className="pl-9 h-9"
                        />
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <span className="text-sm text-muted-foreground">Дата публикации:</span>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className={cn(
                          "min-w-[168px] justify-between font-normal",
                          !releaseDateFromDraft && "text-muted-foreground"
                        )}
                      >
                        {releaseDateFromDraft ? (
                          format(
                            parseISO(releaseDateFromDraft + "T12:00:00"),
                            "PPP",
                            { locale: ru }
                          )
                        ) : (
                          <span>От</span>
                        )}
                        <CalendarIcon className="h-4 w-4 opacity-50 shrink-0" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        locale={ru}
                        selected={
                          releaseDateFromDraft
                            ? parseISO(releaseDateFromDraft + "T12:00:00")
                            : undefined
                        }
                        onSelect={(date) =>
                          date && setReleaseDateFromDraft(format(date, "yyyy-MM-dd"))
                        }
                      />
                    </PopoverContent>
                  </Popover>
                  <span className="text-sm text-muted-foreground">-</span>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className={cn(
                          "min-w-[168px] justify-between font-normal",
                          !releaseDateToDraft && "text-muted-foreground"
                        )}
                      >
                        {releaseDateToDraft ? (
                          format(
                            parseISO(releaseDateToDraft + "T12:00:00"),
                            "PPP",
                            { locale: ru }
                          )
                        ) : (
                          <span>До</span>
                        )}
                        <CalendarIcon className="h-4 w-4 opacity-50 shrink-0" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        locale={ru}
                        selected={
                          releaseDateToDraft
                            ? parseISO(releaseDateToDraft + "T12:00:00")
                            : undefined
                        }
                        onSelect={(date) =>
                          date && setReleaseDateToDraft(format(date, "yyyy-MM-dd"))
                        }
                      />
                    </PopoverContent>
                  </Popover>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setReleaseDateFromApplied(releaseDateFromDraft)
                      setReleaseDateToApplied(releaseDateToDraft)
                    }}
                  >
                    ОК
                  </Button>
                  {(releaseDateFromDraft ||
                    releaseDateToDraft ||
                    releaseDateFromApplied ||
                    releaseDateToApplied) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setReleaseDateFromDraft("")
                        setReleaseDateToDraft("")
                        setReleaseDateFromApplied("")
                        setReleaseDateToApplied("")
                      }}
                    >
                      Сбросить дату
                    </Button>
                  )}
                </div>
                </div>
              ) : null}
            </div>
            {hasViewContent ? (
              <div className="grid items-start gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,46%)] lg:items-stretch lg:overflow-hidden">
                <div className="min-w-0 space-y-4 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
                  {isUploadDraftsView ? (
                    <div className="space-y-3">
                      <p className="text-sm text-muted-foreground">
                        Заявки на загрузку (ещё не финализированы в трек), включая истёкшие и отменённые - можно
                        открыть, поправить статус и при необходимости нажать "Создать трек на модерации".
                      </p>
                      <div className="space-y-2">
                        {displayUploadDrafts.map((d) => {
                          const title = `${d.payload.trackName ?? ""}`.trim() || "Без названия"
                          const artist = `${d.payload.artistName ?? ""}`.trim() || "-"
                          return (
                            <div
                              key={d.id}
                              className={
                                d.status === "expired" || d.status === "cancelled"
                                  ? "border rounded-md p-3 flex flex-col gap-2 md:flex-row md:items-center md:justify-between border-amber-500/40 bg-amber-500/5"
                                  : "border rounded-md p-3 flex flex-col gap-2 md:flex-row md:items-center md:justify-between"
                              }
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <div className="w-12 h-12 rounded overflow-hidden bg-muted shrink-0">
                                  {d.coverRelPath ? (
                                    <img
                                      src={`/api/admin/upload-drafts/${encodeURIComponent(d.id)}/cover`}
                                      alt=""
                                      className="w-full h-full object-cover"
                                      onError={(e) => {
                                        ;(e.target as HTMLImageElement).style.display = "none"
                                      }}
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center p-1 text-center text-[9px] text-muted-foreground leading-tight">
                                      {d.payload.requestAiCover ? `ИИ ${AI_COVER_REQUEST_PRICE_RUB} руб.` : "Нет"}
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="font-medium truncate">{title}</p>
                                  <p className="text-sm text-muted-foreground truncate">{artist}</p>
                                  <p className="text-xs text-muted-foreground truncate">
                                    Пользователь: {d.userId}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {d.kind === "album" ? "Альбом" : "Сингл"} · обновлён{" "}
                                    {format(new Date(d.updatedAt), "d MMM yyyy, HH:mm", { locale: ru })}
                                  </p>
                                  {d.audioRelPath ? (
                                    <p className="text-xs text-muted-foreground">WAV в черновике</p>
                                  ) : (
                                    <p className="text-xs text-amber-700 dark:text-amber-300">WAV не загружен</p>
                                  )}
                                </div>
                              </div>
                              <div className="flex gap-2 flex-wrap items-center shrink-0">
                                <Select
                                  value={d.status}
                                  onValueChange={(v) =>
                                    void handleUploadDraftStatusChange(d.id, v as UploadDraftStatus)
                                  }
                                  disabled={updatingDraftId === d.id}
                                >
                                  <SelectTrigger className="w-[200px]">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {UPLOAD_DRAFT_STATUS_OPTIONS.map((opt) => (
                                      <SelectItem key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                <Button
                                  variant="outline"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Подробнее"
                                  aria-label="Подробнее"
                                  onClick={() => handleViewUploadDraft(d)}
                                >
                                  <Eye className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="destructive"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Удалить"
                                  aria-label="Удалить"
                                  onClick={() => handleUploadDraftDeleteClick(d)}
                                  disabled={deletingId === d.id}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ) : (
                    <Tabs
                      value={tracksTab}
                      onValueChange={(value) => setTracksTab(value as "grouped" | "simple")}
                      className="w-full"
                    >
              <TabsContent value="grouped" className="mt-0 space-y-3">
                <Card className="gap-0 py-0">
                  <CardContent className="px-3 py-2">
                    {artistsIndexLoading ? (
                      <p className="text-sm text-muted-foreground">Загрузка артистов…</p>
                    ) : availableArtistLetters.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Нет треков по текущему фильтру</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {availableArtistLetters.map((letter) => {
                          const count = artistsByLetter.get(letter)?.length ?? 0
                          const isActive = !artistSearchNorm && groupedLetter === letter
                          return (
                            <Button
                              key={letter}
                              type="button"
                              size="sm"
                              variant={isActive ? "default" : "outline"}
                              className="h-8 min-w-9 px-2"
                              onClick={() => {
                                setArtistSearchQuery("")
                                setGroupedLetter(letter)
                                setSelectedGroupedArtist(null)
                              }}
                            >
                              <span className="font-semibold">{letter}</span>
                              <span
                                className={cn(
                                  "ml-1 text-[11px]",
                                  isActive ? "text-primary-foreground/80" : "text-muted-foreground"
                                )}
                              >
                                {count}
                              </span>
                            </Button>
                          )
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>
                {artistSearchResults ? (
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-lg">Результаты поиска</CardTitle>
                      <p className="text-sm text-muted-foreground">
                        Найдено артистов: {artistSearchResults.length}
                      </p>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {artistSearchResults.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Ничего не найдено</p>
                      ) : (
                        artistSearchResults.map((artist) => (
                          <div key={artist.name} className="space-y-2">
                            <button
                              type="button"
                              className={cn(
                                "w-full text-left rounded-md border px-4 py-3 hover:bg-muted/50 transition-colors flex items-center justify-between gap-3",
                                selectedGroupedArtist === artist.name && "border-primary bg-muted/40"
                              )}
                              onClick={() =>
                                setSelectedGroupedArtist((prev) =>
                                  prev === artist.name ? null : artist.name
                                )
                              }
                            >
                              <span className="font-medium">{artist.name}</span>
                              <span className="text-sm text-muted-foreground shrink-0">
                                {ruTracksCountLabel(artist.count)}
                              </span>
                            </button>
                            {selectedGroupedArtist === artist.name
                              ? renderSelectedArtistTracksPanel()
                              : null}
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                ) : groupedLetter ? (
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-lg">
                        Артисты на "{groupedLetter}"
                      </CardTitle>
                      <p className="text-sm text-muted-foreground">
                        {(artistsByLetter.get(groupedLetter) ?? []).length}{" "}
                        {(artistsByLetter.get(groupedLetter) ?? []).length === 1
                          ? "артист"
                          : "артистов"}
                      </p>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {(artistsByLetter.get(groupedLetter) ?? []).map((artist) => (
                        <div key={artist.name} className="space-y-2">
                          <button
                            type="button"
                            className={cn(
                              "w-full text-left rounded-md border px-4 py-3 hover:bg-muted/50 transition-colors flex items-center justify-between gap-3",
                              selectedGroupedArtist === artist.name && "border-primary bg-muted/40"
                            )}
                            onClick={() =>
                              setSelectedGroupedArtist((prev) =>
                                prev === artist.name ? null : artist.name
                              )
                            }
                          >
                            <span className="font-medium">{artist.name}</span>
                            <span className="text-sm text-muted-foreground shrink-0">
                              {ruTracksCountLabel(artist.count)}
                            </span>
                          </button>
                          {selectedGroupedArtist === artist.name
                            ? renderSelectedArtistTracksPanel()
                            : null}
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                ) : null}
              </TabsContent>
              <TabsContent value="simple" className="mt-0">
                <Card className="gap-0 py-0">
                  <CardHeader className="gap-2 px-3 py-2 pb-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                      <span>
                        Показано {simpleListTracksVisible.length} из {simpleListTracks.length}
                      </span>
                      <span className="hidden sm:inline text-border">|</span>
                      <span>Сортировка:</span>
                      <Select
                        value={trackListSortField}
                        onValueChange={(value) => setTrackListSortField(value as TrackListSortField)}
                      >
                        <SelectTrigger className="h-8 w-[200px] bg-background">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="releaseDate">По дате публикации</SelectItem>
                          <SelectItem value="createdAt">По дате создания</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select
                        value={trackListSortDirection}
                        onValueChange={(value) => setTrackListSortDirection(value as "asc" | "desc")}
                      >
                        <SelectTrigger className="h-8 w-[160px] bg-background">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="asc">Сначала старые</SelectItem>
                          <SelectItem value="desc">Сначала новые</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </CardHeader>
                  <CardContent className="overflow-x-auto px-3 pb-3 pt-0">
                    <Table className="min-w-[820px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="min-w-[200px]">Артист / трек</TableHead>
                          <TableHead className="min-w-[100px]">Тип релиза</TableHead>
                          <TableHead className="min-w-[130px]">Даты</TableHead>
                          <TableHead className="min-w-[140px]">Коды</TableHead>
                          <TableHead className="min-w-[170px]">Статус</TableHead>
                          <TableHead className="min-w-[250px] text-right">Действия</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {simpleListTracksVisible.map((track) => (
                          <TableRow
                            key={track.id}
                            className={
                              selectedTrack?.id === track.id
                                ? "cursor-pointer bg-primary/10 hover:bg-primary/15"
                                : "cursor-pointer hover:bg-muted/50"
                            }
                            onClick={() => handleViewDetails(track)}
                          >
                            <TableCell className="max-w-[280px] whitespace-normal align-top">
                              <div className="space-y-0.5">
                                <p className="font-medium leading-snug">
                                  {track.artistName?.trim() || "Без имени артиста"}
                                </p>
                                <p className="leading-snug">{trackListDisplayName(track)}</p>
                                <p className="text-xs text-muted-foreground break-all leading-snug">
                                  {track.userId}
                                </p>
                              </div>
                            </TableCell>
                            <TableCell className="align-top whitespace-normal">
                              {track.albumId ? trackAlbumTitleById[track.albumId] ?? "-" : "Сингл"}
                            </TableCell>
                            <TableCell className="align-top whitespace-normal text-sm">
                              <div className="space-y-1 leading-snug">
                                <p>
                                  <span className="text-xs text-muted-foreground">Создан: </span>
                                  {format(new Date(track.createdAt), "d MMM yyyy, HH:mm", {
                                    locale: ru,
                                  })}
                                </p>
                                <p>
                                  <span className="text-xs text-muted-foreground">
                                    Публикация:{" "}
                                  </span>
                                  {track.releaseDate
                                    ? format(publicationDate(track), "d MMM yyyy", {
                                        locale: ru,
                                      })
                                    : "-"}
                                </p>
                              </div>
                            </TableCell>
                            <TableCell className="align-top whitespace-normal text-sm">
                              <div className="space-y-0.5 leading-snug font-mono text-xs">
                                <p>
                                  <span className="text-muted-foreground font-sans">Арт: </span>
                                  {track.catalogNumber?.trim() || "-"}
                                </p>
                                <p>
                                  <span className="text-muted-foreground font-sans">ISRC: </span>
                                  {track.isrc?.trim() || "-"}
                                </p>
                                <p>
                                  <span className="text-muted-foreground font-sans">UPC: </span>
                                  {track.upc?.trim() || "-"}
                                </p>
                              </div>
                            </TableCell>
                            <TableCell
                              className="align-top"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Select
                                value={track.status}
                                onValueChange={(v) =>
                                  handleStatusChange(track.id, v as TrackStatus)
                                }
                                disabled={updatingId === track.id}
                              >
                                <SelectTrigger className="w-[170px]">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {STATUS_OPTIONS.map((opt) => (
                                    <SelectItem key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </TableCell>
                            <TableCell
                              className="align-top"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-center justify-end gap-1.5 flex-nowrap">
                                <Button
                                  variant="outline"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Скачать wav"
                                  aria-label="Скачать wav"
                                  onClick={() =>
                                    void handleDownloadTrack(
                                      track.id,
                                      track.trackName,
                                      track.artistName
                                    )
                                  }
                                >
                                  <FileAudio className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="outline"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Скачать обложку"
                                  aria-label="Скачать обложку"
                                  disabled={!track.coverPath?.trim()}
                                  onClick={() =>
                                    void handleDownloadCover(
                                      track.id,
                                      track.trackName,
                                      track.artistName
                                    )
                                  }
                                >
                                  <ImageIcon className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="outline"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Скопировать текст песни"
                                  aria-label="Скопировать текст песни"
                                  disabled={
                                    track.isInstrumental || !track.lyricsText?.trim()
                                  }
                                  onClick={() => void handleCopyLyrics(track)}
                                >
                                  <FileText className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="outline"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Открыть смартлинк"
                                  aria-label="Открыть смартлинк"
                                  disabled={!track.smartlinkSlug?.trim()}
                                  onClick={() => handleOpenSmartlink(track)}
                                >
                                  <Link2 className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="outline"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Карточка пользователя"
                                  aria-label="Карточка пользователя"
                                  disabled={!track.userId?.trim()}
                                  onClick={() => void handleOpenCabinetUser(track.userId)}
                                >
                                  <Users className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="outline"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Подробнее"
                                  aria-label="Подробнее"
                                  onClick={() => handleViewDetails(track)}
                                >
                                  <Eye className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="destructive"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Удалить"
                                  aria-label="Удалить"
                                  onClick={() => handleDeleteClick(track)}
                                  disabled={deletingId === track.id}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    {simpleListHasMore ? (
                      <div className="flex flex-col items-center gap-2 pt-4">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() =>
                            setSimpleListVisibleCount((n) => n + SIMPLE_LIST_PAGE_SIZE)
                          }
                        >
                          Еще (+{SIMPLE_LIST_PAGE_SIZE})
                        </Button>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              </TabsContent>
                    </Tabs>
                  )}
                </div>
        <aside className="flex min-h-[24rem] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm lg:min-h-0 lg:h-full lg:max-h-full">
          {!(selectedTrack || selectedUploadDraft) || !trackDraft ? (
            <>
              <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border px-4 py-3">
                <div className="min-w-0">
                  <p className="text-base font-semibold leading-tight">Карточка трека</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Выберите трек в списке слева
                  </p>
                </div>
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center p-6">
                <p className="text-center text-sm text-muted-foreground">
                  Клик по строке трека открывает карточку здесь, без модалки.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="shrink-0 space-y-3 border-b border-border px-3 py-3">
                <div className="flex items-start gap-3">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-md border border-border bg-muted">
                    {selectedTrack?.coverPath?.trim() ? (
                      <img
                        src={media.trackCoverUrl}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : selectedUploadDraft?.coverRelPath ? (
                      <img
                        src={`/api/admin/upload-drafts/${encodeURIComponent(selectedUploadDraft.id)}/cover?t=${coverRefreshKey[selectedUploadDraft.id] || 0}`}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[10px] text-muted-foreground">
                        Нет
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-base font-semibold leading-tight">
                          {trackDraft.trackName.trim() || "Без названия"}
                        </p>
                        <p className="truncate text-sm text-muted-foreground">
                          {trackDraft.artistName.trim() || "Без исполнителя"}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                          {selectedUploadDraft
                            ? `черновик · ${selectedUploadDraft.id}`
                            : `id: ${selectedTrack?.id}`}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="shrink-0"
                        onClick={closeTrackEditor}
                      >
                        Закрыть
                      </Button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
                          adminStatusHeaderTone(
                            selectedTrack ? trackDraft.status : uploadDraftRowStatus
                          )
                        )}
                      >
                        {selectedTrack
                          ? STATUS_OPTIONS.find((o) => o.value === trackDraft.status)?.label ||
                            trackDraft.status
                          : UPLOAD_DRAFT_STATUS_OPTIONS.find(
                              (o) => o.value === uploadDraftRowStatus
                            )?.label || uploadDraftRowStatus}
                      </span>
                      {trackEditorDirty ? (
                        <span className="shrink-0 rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-200 ring-1 ring-inset ring-amber-500/30">
                          Есть несохранённые изменения
                        </span>
                      ) : null}
                      {selectedTrack ? (
                        <TrackAudioPlayer
                          key={selectedTrack.id}
                          src={`/api/admin/uploads/audio/${selectedTrack.id}`}
                        />
                      ) : selectedUploadDraft?.audioRelPath ? (
                        <TrackAudioPlayer
                          key={`${selectedUploadDraft.id}-${media.draftAudioFileInputKey}`}
                          src={`/api/admin/upload-drafts/${encodeURIComponent(selectedUploadDraft.id)}/audio`}
                        />
                      ) : null}
                    </div>
                  </div>
                </div>

                {selectedTrack?.status === "released" && !trackEditorDirty ? (
                  <AudioReadinessCheck key={selectedTrack.id} id={selectedTrack.id} />
                ) : null}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {selectedTrack ? (
                    <div className="space-y-1">
                      <Label className="text-xs">Статус модерации</Label>
                      <Select
                        value={trackDraft.status}
                        onValueChange={(v) =>
                          setTrackDraft((d) => (d ? { ...d, status: v as TrackStatus } : d))
                        }
                      >
                        <SelectTrigger className="h-9 w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {STATUS_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <Label className="text-xs">Статус черновика</Label>
                      <Select
                        value={uploadDraftRowStatus}
                        onValueChange={(v) => setUploadDraftRowStatus(v as UploadDraftStatus)}
                      >
                        <SelectTrigger className="h-9 w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {UPLOAD_DRAFT_STATUS_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label className="text-xs">Дата публикации</Label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={cn(
                            "h-9 w-full justify-between font-normal",
                            !trackDraft.releaseDate && "text-muted-foreground"
                          )}
                        >
                          {trackDraft.releaseDate ? (
                            format(parseISO(trackDraft.releaseDate + "T12:00:00"), "PPP", {
                              locale: ru,
                            })
                          ) : (
                            <span>Выберите дату</span>
                          )}
                          <CalendarIcon className="h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          selected={
                            trackDraft.releaseDate
                              ? parseISO(trackDraft.releaseDate + "T12:00:00")
                              : undefined
                          }
                          onSelect={(date) =>
                            setTrackDraft((d) =>
                              d && date ? { ...d, releaseDate: format(date, "yyyy-MM-dd") } : d
                            )
                          }
                        />
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    onClick={selectedTrack ? handleSaveTrackCard : handleSaveUploadDraft}
                    disabled={saveDisabled}
                  >
                    <Save className="mr-1 h-4 w-4" />
                    {savingTrackId === (selectedTrack?.id ?? selectedUploadDraft?.id)
                      ? "Сохранение…"
                      : "Сохранить"}
                  </Button>
                  {selectedTrack ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          handleDownloadTrack(
                            selectedTrack.id,
                            trackDraft.trackName,
                            trackDraft.artistName
                          )
                        }
                      >
                        <Download className="mr-1 h-4 w-4" />
                        WAV
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          handleDownloadCover(
                            selectedTrack.id,
                            trackDraft.trackName,
                            trackDraft.artistName
                          )
                        }
                      >
                        <ImageIcon className="mr-1 h-4 w-4" />
                        Обложка
                      </Button>
                    </>
                  ) : selectedUploadDraft ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={!selectedUploadDraft.audioRelPath}
                        onClick={() =>
                          void handleDownloadUploadDraftAudio(
                            selectedUploadDraft.id,
                            trackDraft.trackName,
                            trackDraft.artistName
                          )
                        }
                      >
                        <Download className="mr-1 h-4 w-4" />
                        WAV
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!selectedUploadDraft.coverRelPath}
                        onClick={() =>
                          void handleDownloadUploadDraftCover(
                            selectedUploadDraft.id,
                            trackDraft.trackName,
                            trackDraft.artistName
                          )
                        }
                      >
                        <ImageIcon className="mr-1 h-4 w-4" />
                        Обложка
                      </Button>
                      {selectedUploadDraft.status !== "finalized" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleFinalizeUploadDraft()}
                          disabled={
                            finalizingDraftId === selectedUploadDraft.id ||
                            savingTrackId === selectedUploadDraft.id
                          }
                        >
                          <FileCheck className="mr-1 h-4 w-4" />
                          {finalizingDraftId === selectedUploadDraft.id
                            ? "Создание…"
                            : "В модерацию"}
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>

              <Tabs
                value={trackEditorTab}
                onValueChange={(v) =>
                  setTrackEditorTab(
                    v as "moderation" | "release" | "content" | "distribution" | "history"
                  )
                }
                className="flex min-h-0 flex-1 flex-col"
              >
                <TabsList className="h-auto w-full shrink-0 flex-wrap justify-start gap-1 rounded-none border-b border-border bg-transparent p-2">
                  <TabsTrigger value="moderation" className="text-xs sm:text-sm">
                    Модерация
                    {moderationTabNeedsAttention ? (
                      <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
                    ) : null}
                  </TabsTrigger>
                  <TabsTrigger value="release" className="text-xs sm:text-sm">
                    Релиз
                    {releaseTabNeedsAttention ? (
                      <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
                    ) : null}
                  </TabsTrigger>
                  <TabsTrigger value="content" className="text-xs sm:text-sm">
                    Контент
                  </TabsTrigger>
                  <TabsTrigger value="distribution" className="text-xs sm:text-sm">
                    Дистрибуция
                  </TabsTrigger>
                  <TabsTrigger value="history" className="text-xs sm:text-sm">
                    История
                  </TabsTrigger>
                </TabsList>

                <div className="cabinet-sidebar-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3">
                  <TabsContent value="moderation" className="mt-0 space-y-4">
                  {selectedTrack &&
                  (selectedTrack.needsAiCover ||
                    (trackEditBundleAddonsFetched && trackEditBundleAddons.length > 0)) ? (
                    <Alert className="mb-3 border-border bg-muted/40">
                      <Info className="h-4 w-4 text-muted-foreground" />
                      <AlertTitle>Заказанные доп. услуги при загрузке</AlertTitle>
                      <AlertDescription>
                        <ul className="list-disc space-y-0.5 pl-5 text-foreground">
                          {selectedTrack.needsAiCover && !trackEditBundleAddons.some(item => item.type === "track_cover") ? (
                            <li key="ai-cover-order">{ruMessages.cabinet.promotion.aiCover.title}</li>
                          ) : null}
                          {trackEditBundleAddons.map((line, idx) => (
                            <li key={`${line.type}-${line.quantity}-${idx}`}>
                              {formatUploadAddonBundleLine(line, ruMessages.cabinet.promotion)}
                            </li>
                          ))}
                        </ul>
                      </AlertDescription>
                    </Alert>
                  ) : null}
                    <div className="grid grid-cols-1 gap-4">
                    {selectedTrack ? (
                      <div className="space-y-2">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <Label htmlFor="admin-mod-note">
                            Комментарий модерации (при "Отклонено" / "Отозван" / "Требуется доработка")
                          </Label>
                          <AdminModerationNoteTemplates
                            onApply={(text) =>
                              setTrackDraft((d) => (d ? { ...d, moderationNote: text } : d))
                            }
                          />
                        </div>
                        <Textarea
                          id="admin-mod-note"
                          className="min-h-[80px]"
                          value={trackDraft.moderationNote}
                          onChange={(e) =>
                            setTrackDraft((d) =>
                              d ? { ...d, moderationNote: e.target.value } : d
                            )
                          }
                        />
                        {(selectedTrack.moderationNotesHistory?.length ?? 0) > 0 ? (
                          <div className="space-y-2 rounded-md bg-muted/30 px-3 py-2">
                            <button
                              type="button"
                              className="flex w-full items-center justify-between gap-2 text-left"
                              onClick={() => setModerationHistoryExpanded((v) => !v)}
                              aria-expanded={moderationHistoryExpanded}
                            >
                              <p className="text-xs font-medium text-muted-foreground">
                                История комментариев
                                <span className="ml-1.5 tabular-nums text-muted-foreground/70">
                                  ({selectedTrack.moderationNotesHistory?.length ?? 0})
                                </span>
                              </p>
                              {moderationHistoryExpanded ? (
                                <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
                              ) : (
                                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                              )}
                            </button>
                            {moderationHistoryExpanded ? (
                              <ul className="space-y-2">
                                {[...(selectedTrack.moderationNotesHistory ?? [])]
                                  .slice()
                                  .reverse()
                                  .map((entry, idx) => (
                                    <li
                                      key={`${entry.at}-${idx}`}
                                      className="border-l-2 border-border/60 pl-3 text-sm"
                                    >
                                      <p className="text-xs text-muted-foreground">
                                        <span className="font-medium text-amber-700 dark:text-amber-400">
                                          {(() => {
                                            try {
                                              return format(new Date(entry.at), "d MMM yyyy, HH:mm", {
                                                locale: ru,
                                              })
                                            } catch {
                                              return entry.at
                                            }
                                          })()}
                                        </span>
                                        {entry.fromStatus ? (
                                          <span className="text-muted-foreground">
                                            {" · "}
                                            {entry.fromStatus}
                                          </span>
                                        ) : null}
                                      </p>
                                      <p className="whitespace-pre-wrap text-muted-foreground/90">
                                        {entry.note}
                                      </p>
                                    </li>
                                  ))}
                              </ul>
                            ) : null}
                          </div>
                        ) : null}
                        <div className="space-y-2 rounded-md border border-violet-500/30 bg-violet-500/5 p-3">
                          <Label htmlFor="admin-ai-analysis">
                            AI-анализ релиза
                          </Label>
                          <p className="text-xs text-muted-foreground">
                            Если заполнено - в кабинете артиста появится бейдж "AI-анализ" и
                            уведомление. Для альбома текст один на весь релиз.
                          </p>
                          <Textarea
                            id="admin-ai-analysis"
                            className="min-h-[120px]"
                            placeholder="Сильные стороны, аудитория, куда продвигать…"
                            value={trackDraft.aiAnalysisText}
                            onChange={(e) =>
                              setTrackDraft((d) =>
                                d ? { ...d, aiAnalysisText: e.target.value } : d
                              )
                            }
                          />
                        </div>
                      </div>
                    ) : null}

                    
                    </div>
                  </TabsContent>

                  <TrackReleaseTab
                    trackDraft={trackDraft}
                    setTrackDraft={setTrackDraft}
                    selectedTrack={selectedTrack}
                    selectedUploadDraft={selectedUploadDraft}
                    albums={albums}
                  />

                  <TrackContentTab
                    trackDraft={trackDraft}
                    setTrackDraft={setTrackDraft}
                    lyricsExpanded={lyricsExpanded}
                    setLyricsExpanded={setLyricsExpanded}
                  />

                  <TrackDistributionTab
                    trackDraft={trackDraft}
                    setTrackDraft={setTrackDraft}
                    selectedTrack={selectedTrack}
                    selectedUploadDraft={selectedUploadDraft}
                    media={media}
                    resolvingTrackLinks={resolvingTrackLinks}
                    handleResolveTrackPlatformLinks={handleResolveTrackPlatformLinks}
                    handleOpenCabinetUser={handleOpenCabinetUser}
                    handleCopySmartlink={handleCopySmartlink}
                    getSmartlinkUrl={getSmartlinkUrl}
                  />

                  <TabsContent value="history" className="mt-0 space-y-4">
                    {selectedTrack ? (
                      <AdminReleaseEntityVersions trackId={selectedTrack.id} />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        История версий доступна после создания трека из черновика.
                      </p>
                    )}
                  </TabsContent>

                </div>
              </Tabs>
            </>
          )}
        </aside>

              </div>
            ) : null}
          </>
        )}
        <Dialog
          open={albumModOpen}
          onOpenChange={(open) => {
            if (!open) setAlbumModClearOpen(false)
            setAlbumModOpen(open)
          }}
        >
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Статус и комментарий для альбома</DialogTitle>
              <DialogDescription>
                Изменения применятся ко всем {albumModTrackCount} трекам этого альбома. Статус "не
                менять" оставит текущий статус каждого трека без изменений.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Статус модерации</Label>
                <Select value={albumModStatus} onValueChange={setAlbumModStatus}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Статус" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__keep__">Не менять статус</SelectItem>
                    {STATUS_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <Label htmlFor="album-mod-note">Комментарий модерации</Label>
                  <AdminModerationNoteTemplates
                    disabled={albumModSaving}
                    onApply={(text) => setAlbumModNote(text)}
                  />
                </div>
                <Textarea
                  id="album-mod-note"
                  className="min-h-[100px]"
                  placeholder="Одинаковый текст для всех треков альбома (необязательно)"
                  value={albumModNote}
                  onChange={(e) => setAlbumModNote(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Пустое поле - не менять комментарий у треков.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={albumModSaving}
                  onClick={() => setAlbumModClearOpen(true)}
                >
                  Очистить комментарий у всех треков
                </Button>
              </div>
              <div className="flex gap-2 pt-2 flex-wrap">
                <Button onClick={handleAlbumModSave} disabled={albumModSaving}>
                  {albumModSaving ? "Сохранение…" : "Применить ко всем трекам"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setAlbumModOpen(false)}
                  disabled={albumModSaving}
                >
                  Отмена
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
        <AlertDialog open={albumModClearOpen} onOpenChange={setAlbumModClearOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Очистить комментарии модерации?</AlertDialogTitle>
              <AlertDialogDescription>
                У всех {albumModTrackCount} треков этого альбома поле "комментарий модерации" будет
                сброшено. Статусы треков не изменятся.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={albumModSaving}>Отмена</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={albumModSaving}
                onClick={(e) => {
                  e.preventDefault()
                  void handleAlbumModClearComments()
                }}
              >
                {albumModSaving ? "Очистка…" : "Очистить у всех"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <Dialog open={albumBulkOpen} onOpenChange={setAlbumBulkOpen}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Артикул, UPC и ссылки для альбома</DialogTitle>
              <DialogDescription>
                Только изменённые поля будут применены ко всем трекам альбома ({albumBulkTrackCount}).
                {albumBulkInitial.albumLink && " Изменения ссылок попадут и на смартлинк альбома."}
                {" "}Если значения различаются, оставьте поле пустым, чтобы сохранить их.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                {albumBulkInitial.albumLink && (
                  <Button type="button" className="mb-3 flex" variant="outline" size="sm"
                    onClick={() => handleCopySmartlink(albumBulkInitial.albumLink!.slug)}>
                    <Link2 className="size-4" />Скопировать смартлинк альбома
                  </Button>
                )}
                <label className="text-sm font-medium text-muted-foreground">Артикул</label>
                <Input
                  className="font-mono mt-1 max-w-xs"
                  placeholder={albumBulkInitial.catalogNumber === undefined ? "Разные артикулы" : "PRLXM000025"}
                  value={albumBulkCatalogNumber}
                  onChange={(e) => setAlbumBulkCatalogNumber(e.target.value)}
                />
              </div>
              <div>
                <label className="text-sm font-medium text-muted-foreground">UPC</label>
                <Input
                  className="font-mono mt-1 max-w-xs"
                  placeholder={albumBulkInitial.upc === undefined ? "Разные UPC" : "UPC"}
                  value={albumBulkUpc}
                  disabled={albumBulkSaving || resolvingAlbumLinks}
                  onChange={(e) => setAlbumBulkUpc(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-medium text-muted-foreground">
                    Ссылки на стриминговые платформы
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={albumBulkSaving || resolvingAlbumLinks || !albumBulkUpc.trim()}
                    onClick={() => void handleResolveAlbumBulkPlatformLinks()}
                  >
                    {resolvingAlbumLinks ? (
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    ) : (
                      <Wand2 className="h-4 w-4 mr-1" />
                    )}
                    {resolvingAlbumLinks ? "Ищем…" : "Подтянуть по UPC"}
                  </Button>
                </div>
                <div className="grid gap-2">
                  {SMARTLINK_PLATFORMS.map(({ key, label }) => {
                    const mixed = albumBulkInitial.links[key] === undefined
                    const clearAll = mixed && albumBulkPlatformLinks[key] === ""
                    const setLink = (value: string | undefined) =>
                      setAlbumBulkPlatformLinks((prev) => ({ ...prev, [key]: value }))
                    return (
                      <div key={key} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor={`bulk-${key}`} className="text-xs text-muted-foreground">{label}</label>
                          {mixed && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={albumBulkSaving}
                              onClick={() => setLink(clearAll ? undefined : "")}
                            >
                              {clearAll ? "Отменить очистку" : "Очистить у всех"}
                            </Button>
                          )}
                        </div>
                        <Input
                          id={`bulk-${key}`}
                          type="url"
                          disabled={albumBulkSaving || clearAll}
                          placeholder={clearAll ? "Ссылки будут удалены" : mixed ? "Разные ссылки" : `URL для ${label}`}
                          value={albumBulkPlatformLinks[key] ?? ""}
                          onChange={(e) => setLink(mixed && !e.target.value.trim() ? undefined : e.target.value)}
                          className="font-mono text-sm"
                        />
                        {mixed && albumBulkInitial.albumLink?.platformLinks[key] && (
                          <p className="break-all text-xs text-muted-foreground">
                            Сейчас у альбома · {albumBulkInitial.albumLink.platformLinks[key]}
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <Button onClick={handleAlbumBulkSave} disabled={albumBulkSaving || resolvingAlbumLinks}>
                  {albumBulkSaving ? "Сохранение…" : "Применить ко всем трекам альбома"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setAlbumBulkOpen(false)}
                  disabled={albumBulkSaving}
                >
                  Отмена
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Удалить трек?</AlertDialogTitle>
              <AlertDialogDescription>
                Вы уверены, что хотите полностью удалить трек "{trackToDelete?.trackName}"? Это действие нельзя отменить. Будет удалён трек, обложка и все связанные данные.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Отмена</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDeleteConfirm}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={deletingId !== null}
              >
                {deletingId ? "Удаление..." : "Удалить"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <AlertDialog
          open={deleteUploadDraftDialogOpen}
          onOpenChange={setDeleteUploadDraftDialogOpen}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Удалить черновик?</AlertDialogTitle>
              <AlertDialogDescription>
                Вы уверены, что хотите удалить черновик "
                {`${uploadDraftToDelete?.payload.trackName ?? ""}`.trim() || "Без названия"}"?
                Это действие нельзя отменить. Будут удалены черновик и связанные файлы.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Отмена</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleUploadDraftDeleteConfirm}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={deletingId !== null}
              >
                {deletingId ? "Удаление..." : "Удалить"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  )
}
