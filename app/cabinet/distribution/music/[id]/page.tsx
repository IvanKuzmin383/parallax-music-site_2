"use client"

import { use, useEffect, useMemo, useRef, useState } from "react"
import * as Tabs from "@radix-ui/react-tabs"
import Link from "next/link"
import Image from "next/image"
import { useSearchParams } from "next/navigation"
import { format, isValid } from "date-fns"
import { ru } from "date-fns/locale"
import { ArrowLeft, ArrowRight, Music, Pencil } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { StatusBadge } from "@/components/cabinet/shared/status-badge"
import { useCabinetReleases } from "@/lib/cabinet/hooks/use-cabinet-releases"
import {
  releaseContinueHref,
  releaseContinueLabel,
  mapReleaseEntityToView,
  mapTrackToRelease,
} from "@/lib/cabinet/adapters/map-track-to-release"
import { RELEASE_WORKFLOW_ACTIONS } from "@/lib/cabinet/release-workflow-actions"
import {
  ModerationNoteAside,
  ReleaseInformation,
  ReleaseTrackListPlayer,
} from "@/components/cabinet/releases/release-detail-panels"
import {
  AiAnalysisBadge,
  AiAnalysisDialog,
  hasAiAnalysisText,
} from "@/components/cabinet/releases/release-ai-analysis"
import { ReleaseStatusTimeline } from "@/components/cabinet/releases/release-status-timeline"
import { ReleaseRecallDialog } from "@/components/cabinet/releases/release-recall-dialog"
import {
  getReleasePlatformEntries,
  ReleasePlatformList,
  ReleaseSmartlinkAction,
  ReleaseTechnicalMetadata,
} from "@/components/cabinet/releases/release-platform-meta"
import type { Release } from "@/lib/releases"
import type { Track } from "@/lib/tracks"
import { shouldShowModerationNoteToArtist } from "@/lib/moderation-note-history"
import { streamingScopeShortLabel } from "@/components/streaming-services-field"
import type { PlatformLinks } from "@/lib/smartlink-platforms"
import { PLATFORM_LINK_KEYS } from "@/lib/smartlink-platforms"

const RELEASE_TABS = [
  { value: "overview", label: "Обзор" },
  { value: "information", label: "Информация" },
  { value: "platforms", label: "Площадки" },
  { value: "promotion", label: "Продвижение" },
] as const

const PLATFORM_PREVIEW_LIMIT = 5
const PROMOTION_PREVIEW_LIMIT = 3
const releasePluralRules = new Intl.PluralRules("ru")

function formatTrackCount(count: number) {
  const form = releasePluralRules.select(count)
  return `${count} ${form === "one" ? "трек" : form === "few" ? "трека" : "треков"}`
}

function ReleasePromotionLinks({ limit }: { limit?: number }) {
  const actions = RELEASE_WORKFLOW_ACTIONS.slice(0, limit)

  return (
    <ul className="grid gap-x-6 @min-[520px]:grid-cols-2">
      {actions.map((action) => (
        <li key={action.id} className="min-w-0 border-b border-border/50">
          <Link href={action.href} className="group flex items-start gap-3 py-3 text-sm focus-visible:outline-ring">
            <action.icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <div className="min-w-0">
              <p className="font-medium group-hover:text-primary">{action.label}</p>
              <p className="mt-0.5 text-muted-foreground">{action.description}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}

export default function ReleaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const searchParams = useSearchParams()
  const autoOpenAi = searchParams.get("ai") === "1"
  const { releases, loading: listLoading } = useCabinetReleases()
  const releaseView = releases.find((r) => r.id === id)

  const [entityRelease, setEntityRelease] = useState<Release | null>(null)
  const [tracks, setTracks] = useState<Track[]>([])
  const [detailLoading, setDetailLoading] = useState(true)
  const [aiOpen, setAiOpen] = useState(false)
  const [recallOpen, setRecallOpen] = useState(false)
  const [activeTab, setActiveTab] = useState("overview")
  const tabListRef = useRef<HTMLDivElement>(null)

  function openTab(value: (typeof RELEASE_TABS)[number]["value"]) {
    setActiveTab(value)
    tabListRef.current?.querySelector<HTMLButtonElement>(`[data-release-tab="${value}"]`)?.focus()
  }

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setDetailLoading(true)
      try {
        const res = await fetch(`/api/cabinet/releases/${id}`, { credentials: "include" })
        if (res.ok) {
          const data = (await res.json()) as { release?: Release; tracks?: Track[] }
          if (!cancelled) {
            setEntityRelease(data.release ?? null)
            setTracks(data.tracks ?? [])
          }
          return
        }

        const tracksRes = await fetch("/api/cabinet/tracks", { credentials: "include" })
        if (!tracksRes.ok) {
          if (!cancelled) {
            setEntityRelease(null)
            setTracks([])
          }
          return
        }
        const all = (((await tracksRes.json()) as { tracks?: Track[] }).tracks ?? [])
        const matched = all.filter(
          (t) => t.id === id || t.albumId === id || t.releaseId === id,
        )
        if (!cancelled) {
          setEntityRelease(null)
          setTracks(
            matched.sort((a, b) => (a.trackOrder ?? 0) - (b.trackOrder ?? 0)),
          )
        }
      } finally {
        if (!cancelled) setDetailLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id])

  const moderationNote = useMemo(() => {
    const status = entityRelease?.status ?? tracks[0]?.status
    if (!shouldShowModerationNoteToArtist(status)) return null
    for (const t of tracks) {
      const note = t.moderationNote?.trim()
      if (note) return note
    }
    return null
  }, [entityRelease?.status, tracks])

  const aiAnalysisText = useMemo(() => {
    const fromRelease = entityRelease?.aiAnalysisText?.trim()
    if (fromRelease) return fromRelease
    const fromView = releaseView?.aiAnalysisText?.trim()
    if (fromView) return fromView
    for (const t of tracks) {
      const text = t.aiAnalysisText?.trim()
      if (text) return text
    }
    return null
  }, [entityRelease?.aiAnalysisText, releaseView?.aiAnalysisText, tracks])

  useEffect(() => {
    if (autoOpenAi && hasAiAnalysisText(aiAnalysisText)) setAiOpen(true)
  }, [autoOpenAi, aiAnalysisText])

  const loading = listLoading || detailLoading

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }

  if (!releaseView && !entityRelease && tracks.length === 0) {
    return (
      <div className="max-w-lg mx-auto text-center space-y-4 py-16">
        <p className="text-muted-foreground">Релиз не найден</p>
        <Button asChild variant="outline">
          <Link href="/cabinet/distribution/music">К списку релизов</Link>
        </Button>
      </div>
    )
  }

  if (releaseView?.kind === "draft") {
    return (
      <div className="max-w-lg mx-auto text-center space-y-4 py-16">
        <p className="text-muted-foreground">Это черновик - продолжите загрузку в мастере</p>
        <Button asChild>
          <Link href={releaseContinueHref(releaseView)}>{releaseContinueLabel(releaseView)}</Link>
        </Button>
      </div>
    )
  }

  const title = releaseView?.title ?? entityRelease?.title ?? tracks[0]?.trackName ?? "Релиз"
  const artist = releaseView?.artist ?? entityRelease?.artistName ?? tracks[0]?.artistName ?? "-"
  const statusLabel =
    releaseView?.status ??
    (entityRelease ? mapReleaseEntityToView(entityRelease, tracks).status : null) ??
    (tracks[0] ? mapTrackToRelease(tracks[0]).status : "Статус неизвестен")
  const releaseDate = releaseView?.releaseDate ?? entityRelease?.releaseDate ?? tracks[0]?.releaseDate
  const parsedDate = releaseDate
    ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(releaseDate) ? `${releaseDate}T12:00:00` : releaseDate)
    : null
  const dateLabel = parsedDate && isValid(parsedDate) ? format(parsedDate, "d MMMM yyyy", { locale: ru }) : null
  const coverUrl =
    releaseView?.coverUrl ??
    (entityRelease?.coverPath ? `/api/cabinet/releases/${entityRelease.id}/cover` : undefined) ??
    (tracks[0]?.coverPath
      ? tracks[0].releaseId
        ? `/api/cabinet/releases/${tracks[0].releaseId}/cover`
        : `/api/cabinet/uploads/cover/${tracks[0].id}`
      : undefined)
  const isAlbum =
    releaseView?.format === "album" ||
    entityRelease?.kind === "album" ||
    Boolean(tracks[0]?.albumId) ||
    tracks.length > 1
  const kindLabel = isAlbum ? "Альбом" : "Сингл"
  const trackCountLabel = formatTrackCount(tracks.length || releaseView?.trackCount || 0)
  const audioReleaseId = entityRelease?.id ?? tracks[0]?.releaseId ?? null
  const pipelineStatus = entityRelease?.status ?? releaseView?.releaseStatus ?? tracks[0]?.status

  const upc =
    entityRelease?.upc?.trim() ||
    tracks.map((t) => t.upc?.trim()).find(Boolean) ||
    null
  const isrc = (() => {
    const values = tracks.map((t) => t.isrc?.trim()).filter(Boolean) as string[]
    if (values.length === 0) return null
    if (!isAlbum) return values[0]
    const unique = [...new Set(values)]
    return unique.length === 1 ? unique[0] : unique.join(", ")
  })()
  const genre = (() => {
    const values = tracks.map((t) => t.genre?.trim()).filter(Boolean) as string[]
    if (values.length === 0) return null
    return [...new Set(values)].join(", ")
  })()
  const territory = tracks[0]?.streamingScope
    ? streamingScopeShortLabel(tracks[0].streamingScope)
    : null
  const smartlinkSlug = tracks.map((t) => t.smartlinkSlug?.trim()).find(Boolean) || null
  const promoStatuses = new Set(["on_moderation", "sent_to_platforms", "approved_by_platforms"])
  const canPromoSmartlink =
    Boolean(pipelineStatus) &&
    promoStatuses.has(pipelineStatus!) &&
    pipelineStatus !== "released"
  const platformLinks = (() => {
    const merged: PlatformLinks = {}
    for (const track of tracks) {
      const links = track.platformLinks
      if (!links) continue
      for (const key of PLATFORM_LINK_KEYS) {
        const url = links[key]?.trim()
        if (url && !merged[key]) merged[key] = url
      }
    }
    return merged
  })()
  const platformEntries = getReleasePlatformEntries(platformLinks)
  const dateCaption = pipelineStatus === "released" ? "Дата выхода" : "Планируемый выход"

  return (
    <div className="@container w-full space-y-5">
      <header className="space-y-4">
        <Button variant="ghost" size="sm" asChild className="-ml-2">
          <Link href="/cabinet/distribution/music">
            <ArrowLeft className="h-4 w-4 mr-1" />
            Все релизы
          </Link>
        </Button>

        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 @min-[580px]:items-center @min-[700px]:gap-x-6">
          <div className="w-28 @min-[400px]:w-36 @min-[840px]:w-48">
            <div className="relative aspect-square overflow-hidden rounded-xl">
              {coverUrl ? (
                <Image src={coverUrl} alt="" fill className="object-cover" unoptimized sizes="192px" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-muted">
                  <Music className="size-8 text-muted-foreground" aria-hidden />
                </div>
              )}
            </div>
          </div>

          <div className="min-w-0 space-y-3">
            <div>
              <p className="text-xs uppercase tracking-widest text-muted-foreground">{kindLabel}</p>
              <h1 className="mt-1 text-2xl font-semibold leading-tight tracking-tight [overflow-wrap:anywhere] @min-[580px]:text-4xl">
                {title}
              </h1>
              <p className="mt-1 text-base text-foreground/80 [overflow-wrap:anywhere]">{artist}</p>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-foreground/75">
              <StatusBadge status={statusLabel} kind="generic" />
              {dateLabel ? (
                <span>{pipelineStatus === "released" ? dateLabel : `${dateCaption} · ${dateLabel}`}</span>
              ) : null}
              <span>{trackCountLabel}</span>
              {hasAiAnalysisText(aiAnalysisText) ? <AiAnalysisBadge onClick={() => setAiOpen(true)} /> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ReleaseSmartlinkAction
                smartlinkSlug={smartlinkSlug}
                smartlinkEditHref={`/cabinet/distribution/music/${id}/smartlink`}
                smartlinkLabel={canPromoSmartlink ? "Создать промо-смартлинк" : "Создать смартлинк"}
              />
              {entityRelease?.status === "on_moderation" ? (
                <ReleaseRecallDialog
                  releaseId={entityRelease.id}
                  title={title}
                  wizardStep={entityRelease.wizardStep}
                  open={recallOpen}
                  onOpenChange={setRecallOpen}
                  trigger={
                    <Button type="button" size="sm" variant="secondary" className="bg-muted/45 hover:bg-muted/85">
                      <Pencil className="size-4" aria-hidden />
                      Редактировать
                    </Button>
                  }
                />
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <Tabs.Root value={activeTab} onValueChange={setActiveTab}>
        <Tabs.List
          ref={tabListRef}
          aria-label="Разделы релиза"
          className="flex gap-x-4 overflow-x-auto border-b border-border/70 @min-[580px]:gap-x-7"
        >
          {RELEASE_TABS.map(({ value, label }) => (
            <Tabs.Trigger
              key={value}
              value={value}
              data-release-tab={value}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent py-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:-outline-offset-2 focus-visible:outline-ring data-[state=active]:border-primary data-[state=active]:text-foreground"
            >
              {label}
              {value === "platforms" && platformEntries.length > 0 ? (
                <span className="text-xs tabular-nums text-muted-foreground">{platformEntries.length}</span>
              ) : null}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <Tabs.Content
          value="overview"
          forceMount
          className="grid items-start gap-6 pt-5 data-[state=inactive]:hidden @min-[740px]:grid-cols-[minmax(0,1.8fr)_minmax(15rem,1fr)] @min-[740px]:gap-x-8"
        >
          {moderationNote ? (
            <div className="@min-[740px]:col-span-2">
              <ModerationNoteAside note={moderationNote} />
            </div>
          ) : null}

          <div className="@container min-w-0 space-y-6">
            <section className="space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold">Треклист</h2>
                <span className="text-sm text-muted-foreground">{trackCountLabel}</span>
              </div>
              {tracks.length > 0 ? (
                <ReleaseTrackListPlayer releaseId={audioReleaseId} tracks={tracks} isAlbum={isAlbum} />
              ) : (
                <p className="text-sm text-muted-foreground">Треки пока недоступны</p>
              )}
            </section>

            <section className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <h2 className="text-lg font-semibold">Продвижение и инструменты</h2>
                <button
                  type="button"
                  onClick={() => openTab("promotion")}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 text-sm font-medium text-foreground/75 hover:text-primary"
                >
                  Все услуги <ArrowRight className="size-3.5" aria-hidden />
                </button>
              </div>
              <ReleasePromotionLinks limit={PROMOTION_PREVIEW_LIMIT} />
            </section>
          </div>

          <section className="min-w-0 space-y-4">
            {pipelineStatus !== "released" ? <ReleaseStatusTimeline status={pipelineStatus} /> : null}
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold">Где слушать</h2>
                {platformEntries.length > 0 ? (
                  <span className="text-sm tabular-nums text-muted-foreground">{platformEntries.length}</span>
                ) : null}
              </div>
              <ReleasePlatformList entries={platformEntries.slice(0, PLATFORM_PREVIEW_LIMIT)} />
              {platformEntries.length > PLATFORM_PREVIEW_LIMIT ? (
                <button
                  type="button"
                  onClick={() => openTab("platforms")}
                  className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 text-left text-sm font-medium text-foreground/75 hover:text-primary"
                >
                  Все площадки <ArrowRight className="size-3.5" aria-hidden />
                </button>
              ) : null}
            </div>
            {pipelineStatus === "released" ? <ReleaseStatusTimeline status={pipelineStatus} /> : null}
          </section>
        </Tabs.Content>

        <Tabs.Content value="information" className="space-y-5 pt-5">
          <h2 className="text-lg font-semibold">Информация о релизе</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-b border-border/50 pb-5 text-sm @min-[720px]:grid-cols-3">
            {[
              ["Название", title],
              ["Артист", artist],
              ["Тип релиза", kindLabel],
              [dateCaption, dateLabel ?? "Не указана"],
              ["Статус", statusLabel],
              ["Треклист", trackCountLabel],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0 space-y-1">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
          <ReleaseTechnicalMetadata upc={upc} isrc={isrc} genre={genre} territory={territory} />
          <ReleaseInformation release={entityRelease} tracks={tracks} isAlbum={isAlbum} />
        </Tabs.Content>

        <Tabs.Content value="platforms" className="space-y-3 pt-5">
          <h2 className="text-lg font-semibold">Где слушать</h2>
          <ReleasePlatformList entries={platformEntries} className="@min-[540px]:grid-cols-2" />
        </Tabs.Content>

        <Tabs.Content value="promotion" className="space-y-3 pt-5">
          <h2 className="text-lg font-semibold">Продвижение и инструменты</h2>
          <ReleasePromotionLinks />
        </Tabs.Content>
      </Tabs.Root>

      {hasAiAnalysisText(aiAnalysisText) ? (
        <AiAnalysisDialog open={aiOpen} onOpenChange={setAiOpen} title={title} text={aiAnalysisText!} />
      ) : null}
    </div>
  )
}
