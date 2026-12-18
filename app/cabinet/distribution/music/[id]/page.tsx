"use client"

import { use, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { useSearchParams } from "next/navigation"
import { format, isValid } from "date-fns"
import { ru } from "date-fns/locale"
import { ArrowLeft, Music } from "lucide-react"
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
  ReleaseInfoButton,
  ReleaseTrackListPlayer,
} from "@/components/cabinet/releases/release-detail-panels"
import {
  AiAnalysisBadge,
  AiAnalysisDialog,
  hasAiAnalysisText,
} from "@/components/cabinet/releases/release-ai-analysis"
import { ReleaseStatusTimeline } from "@/components/cabinet/releases/release-status-timeline"
import { ReleasePlatformMeta, ReleaseTechnicalMetadata } from "@/components/cabinet/releases/release-platform-meta"
import type { Release } from "@/lib/releases"
import type { Track } from "@/lib/tracks"
import { shouldShowModerationNoteToArtist } from "@/lib/moderation-note-history"
import { streamingScopeShortLabel } from "@/components/streaming-services-field"
import type { PlatformLinks } from "@/lib/smartlink-platforms"
import { PLATFORM_LINK_KEYS } from "@/lib/smartlink-platforms"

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

  if (!releaseView && tracks.length === 0) {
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
  const parsedDate = releaseDate ? new Date(releaseDate) : null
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
    tracks.length > 1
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

  return (
    <div className="@container w-full max-w-none space-y-8">
      <div className="space-y-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2">
          <Link href="/cabinet/distribution/music">
            <ArrowLeft className="h-4 w-4 mr-1" />
            Все релизы
          </Link>
        </Button>

        <section className="grid items-start gap-6 @min-[680px]:grid-cols-2 @min-[1080px]:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)] @min-[1080px]:gap-8">
          <div className="min-w-0 @min-[680px]:col-span-2 @min-[1080px]:col-span-1">
            <div className="flex flex-row gap-4 sm:gap-6 items-start min-w-0">
              <div className="relative h-28 w-28 min-[380px]:h-36 min-[380px]:w-36 sm:h-48 sm:w-48 md:h-56 md:w-56 shrink-0 overflow-hidden rounded-xl">
                {coverUrl ? (
                  <Image
                    src={coverUrl}
                    alt=""
                    fill
                    className="object-cover"
                    unoptimized
                    sizes="(max-width: 379px) 112px, (max-width: 639px) 144px, (max-width: 767px) 192px, 224px"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-muted">
                    <Music className="h-8 w-8 sm:h-12 sm:w-12 text-muted-foreground" />
                  </div>
                )}
              </div>
              <div className="space-y-2 sm:space-y-3 min-w-0 flex-1">
                <div>
                  <p className="text-xs sm:text-sm text-muted-foreground uppercase tracking-widest">
                    {isAlbum ? "Альбом" : "Сингл"}
                  </p>
                  <h1 className="text-xl font-semibold tracking-tight leading-tight [overflow-wrap:anywhere] min-[380px]:text-2xl md:text-3xl">
                    {title}
                  </h1>
                  <p className="text-base sm:text-lg text-muted-foreground mt-0.5 sm:mt-1">{artist}</p>
                </div>
                {hasAiAnalysisText(aiAnalysisText) ? (
                  <div>
                    <AiAnalysisBadge onClick={() => setAiOpen(true)} />
                  </div>
                ) : null}
                <ReleaseInfoButton release={entityRelease} tracks={tracks}>
                  <ReleaseTechnicalMetadata upc={upc} isrc={isrc} genre={genre} territory={territory} />
                </ReleaseInfoButton>
              </div>
            </div>
          </div>

          <section className="min-w-0 space-y-3">
            <div className="space-y-1.5 rounded-xl bg-muted/20 p-3">
              <StatusBadge status={statusLabel} kind="generic" />
              {dateLabel ? (
                <p className="text-sm text-foreground/75">
                  {pipelineStatus === "released" ? "Дата выхода" : "Запланированная дата выхода"} · {dateLabel}
                </p>
              ) : null}
            </div>
            {moderationNote ? <ModerationNoteAside note={moderationNote} /> : null}
            <ReleaseStatusTimeline status={pipelineStatus} />
          </section>

          <ReleasePlatformMeta
            smartlinkSlug={smartlinkSlug}
            platformLinks={platformLinks}
            smartlinkEditHref={`/cabinet/distribution/music/${id}/smartlink`}
            smartlinkLabel={canPromoSmartlink ? "Создать промо-смартлинк" : "Создать смартлинк"}
          />
        </section>

        {hasAiAnalysisText(aiAnalysisText) ? (
          <AiAnalysisDialog
            open={aiOpen}
            onOpenChange={setAiOpen}
            title={title}
            text={aiAnalysisText!}
          />
        ) : null}

      </div>

      {tracks.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">{isAlbum ? "Треки альбома" : "Трек"}</h2>
          <ReleaseTrackListPlayer
            releaseId={audioReleaseId}
            tracks={tracks}
            isAlbum={isAlbum}
          />
        </section>
      ) : null}

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Продвижение и инструменты</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {RELEASE_WORKFLOW_ACTIONS.map((action) => (
            <Link
              key={action.id}
              href={action.href}
              className="flex items-start gap-3 rounded-xl bg-muted/15 p-4 transition-colors hover:bg-muted/25"
            >
              <action.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <div>
                <p className="font-medium">{action.label}</p>
                <p className="text-sm text-muted-foreground mt-0.5">{action.description}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
