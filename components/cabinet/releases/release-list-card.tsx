"use client"

import { useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { format, isValid, parseISO } from "date-fns"
import { Disc3, Link2, Megaphone, MoreHorizontal, Trash2, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { StatusBadge } from "@/components/cabinet/shared/status-badge"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { ReleaseView } from "@/lib/cabinet/types"
import {
  formatReleaseKindMeta,
  releaseContinueHref,
  releaseContinueLabel,
  releaseIsRejected,
  releaseNeedsRevision,
} from "@/lib/cabinet/adapters/map-track-to-release"
import { releaseDetailHref } from "@/lib/cabinet/release-presenters"
import {
  AiAnalysisDialog,
  hasAiAnalysisText,
} from "@/components/cabinet/releases/release-ai-analysis"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { getReleaseUploadStartBlockReason } from "@/lib/cabinet-upload-start-guard"
import { UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED } from "@/lib/cabinet-upload-subscription-client"
import { useCabinetSubscription } from "@/components/cabinet/subscription/cabinet-subscription-provider"
import { cn } from "@/lib/utils"
import { smartlinkPublicUrl } from "@/lib/smartlink-public-origin"

export type ReleaseListLayout = "list" | "grid"

const RELEASE_LIST_COLUMNS =
  "@min-[980px]:grid-cols-[4rem_minmax(0,1.35fr)_minmax(0,1fr)_minmax(7.5rem,0.65fr)_minmax(10.5rem,0.85fr)_minmax(6rem,0.6fr)_13.75rem]"
const COVER_ACTION_CLASS =
  "absolute top-2 z-20 bg-zinc-950/65 text-white/85 ring-1 ring-inset ring-white/15 backdrop-blur-md hover:bg-zinc-950/85 hover:text-white focus-visible:ring-white"

export function ReleaseListColumnHeader() {
  return (
    <div
      aria-hidden
      className={cn(
        "hidden gap-x-3 px-3 text-xs font-medium text-muted-foreground @min-[980px]:grid",
        RELEASE_LIST_COLUMNS,
      )}
    >
      <span>Обложка</span>
      <span>Название</span>
      <span>Артист</span>
      <span>UPC</span>
      <span>Статус</span>
      <span>Дата релиза</span>
      <span className="text-right">Действия</span>
    </div>
  )
}

function usesWizardAction(release: ReleaseView): boolean {
  return (
    release.kind === "draft" ||
    release.releaseStatus === "upload_pending" ||
    release.releaseStatus === "rejected" ||
    release.releaseStatus === "awaiting_payment" ||
    release.status.includes("доработ") ||
    release.status.includes("оплат") ||
    release.status === "Черновик"
  )
}

function isDraftRelease(release: ReleaseView): boolean {
  return (
    release.releaseStatus === "draft" ||
    (!release.releaseStatus && release.status === "Черновик")
  )
}

function isOnModerationRelease(release: ReleaseView): boolean {
  return (
    release.releaseStatus === "on_moderation" ||
    (release.status.includes("модерац") && !release.status.includes("доработ"))
  )
}

function isReleasedRelease(release: ReleaseView): boolean {
  return release.releaseStatus === "released" || release.status === "Выпущен"
}

/** Статусы, где можно включить бесплатный промо-смартлинк до релиза. */
function isPromoSmartlinkEligible(release: ReleaseView): boolean {
  const s = release.releaseStatus ?? ""
  if (s === "on_moderation" || s === "sent_to_platforms" || s === "approved_by_platforms") {
    return true
  }
  const label = release.status.toLowerCase()
  return (
    (label.includes("модерац") && !label.includes("доработ")) ||
    label.includes("площадк") ||
    label.includes("отправл")
  )
}

/** Продвижение как sales CTA: модерация / площадки / выпущен. */
function isPromoteEligible(release: ReleaseView): boolean {
  return isReleasedRelease(release) || isPromoSmartlinkEligible(release)
}

function CoverFallback() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-muted/60">
      <Disc3 className="h-6 w-6 text-muted-foreground/70" aria-hidden />
    </div>
  )
}

export function ReleaseListCard({
  release,
  layout,
  onDeleted,
}: {
  release: ReleaseView
  layout: ReleaseListLayout
  onDeleted?: () => void
}) {
  const kindMeta = formatReleaseKindMeta(release)
  const tile = layout === "grid"
  const title = release.title || "Без названия"
  const artist = release.artist?.trim() || "Без артиста"
  const releaseDate = release.releaseDate ? parseISO(release.releaseDate) : null
  const formattedDate = releaseDate && isValid(releaseDate) ? format(releaseDate, "dd.MM.yyyy") : null
  const publicSmartlinkHref = release.publicSmartlinkSlug
    ? smartlinkPublicUrl(release.publicSmartlinkSlug)
    : null
  const wizard = usesWizardAction(release)
  const href = wizard ? releaseContinueHref(release) : releaseDetailHref(release)
  const actionLabel = wizard ? releaseContinueLabel(release) : null
  const showFixAction = actionLabel === "Исправить"
  const showPayAction = actionLabel === "Оплатить"
  const showContinueAction = actionLabel === "Продолжить"
  const showWizardCta = showFixAction || showPayAction || showContinueAction
  const canDelete = isDraftRelease(release)
  const canRecall = isOnModerationRelease(release)
  const router = useRouter()
  const { handleUploadBlock } = useCabinetSubscription()
  const canPromote = isPromoteEligible(release)
  const canShowSmartlink = isReleasedRelease(release) || isPromoSmartlinkEligible(release)
  const smartlinkEditHref = `/cabinet/distribution/music/${release.id}/smartlink`
  const aiAnalysis = release.aiAnalysisText?.trim() || ""
  const showAiAnalysis = hasAiAnalysisText(aiAnalysis)
  const [deleting, setDeleting] = useState(false)
  const [recalling, setRecalling] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [recallConfirmOpen, setRecallConfirmOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [moderationOpen, setModerationOpen] = useState(false)
  const [continueBusy, setContinueBusy] = useState(false)

  const showModerationStatusClick =
    releaseNeedsRevision(release) || releaseIsRejected(release)
  const moderationNote = release.moderationNote?.trim() || ""

  const hasMenu = canDelete || canRecall || canShowSmartlink || showAiAnalysis

  const goWizardOrBlock = async () => {
    if (continueBusy) return
    setContinueBusy(true)
    try {
      const block = await getReleaseUploadStartBlockReason()
      if (block) {
        handleUploadBlock(block || UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED)
        return
      }
      router.push(href)
    } finally {
      setContinueBusy(false)
    }
  }

  const handleDelete = async () => {
    if (deleting) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/cabinet/releases/${release.id}`, {
        method: "DELETE",
        credentials: "include",
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast.error(data.error ?? "Не удалось удалить черновик")
        return
      }
      toast.success("Черновик удалён")
      setConfirmOpen(false)
      onDeleted?.()
    } catch {
      toast.error("Не удалось удалить черновик")
    } finally {
      setDeleting(false)
    }
  }

  const handleRecall = async () => {
    if (recalling) return
    setRecalling(true)
    try {
      const block = await getReleaseUploadStartBlockReason()
      if (block) {
        handleUploadBlock(block || UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED)
        setRecallConfirmOpen(false)
        return
      }
      const res = await fetch(`/api/cabinet/releases/${encodeURIComponent(release.id)}/recall`, {
        method: "POST",
        credentials: "include",
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        release?: { wizardStep?: number }
      }
      if (!res.ok) {
        toast.error(data.error ?? "Не удалось вернуть на редактирование")
        return
      }
      toast.success("Релиз возвращён на редактирование")
      setRecallConfirmOpen(false)
      const step = data.release?.wizardStep ?? release.wizardStep ?? 1
      router.push(`/cabinet/upload/${release.id}?step=${step}`)
    } catch {
      toast.error("Не удалось вернуть на редактирование")
    } finally {
      setRecalling(false)
    }
  }

  const coverInner = release.coverUrl ? (
    <Image
      src={release.coverUrl}
      alt=""
      fill
      className="object-cover"
      unoptimized
      sizes={tile ? "(min-width: 1200px) 220px, (min-width: 768px) 25vw, 50vw" : "64px"}
    />
  ) : (
    <CoverFallback />
  )

  const statusBadge = (
    <StatusBadge
      status={release.status}
      kind="generic"
      withIcon={!tile}
      className="max-w-full whitespace-normal text-left text-[11px] leading-tight"
    />
  )
  const statusNode = showModerationStatusClick ? (
    <button
      type="button"
      onClick={() => setModerationOpen(true)}
      className="relative z-20 inline-flex max-w-full cursor-pointer rounded-full hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={`${release.status}. Показать комментарий модерации`}
      title={moderationNote || "Комментарий модерации"}
    >
      {statusBadge}
    </button>
  ) : (
    <span title={release.status}>{statusBadge}</span>
  )

  const cardTargetClass = "absolute inset-0 z-10 rounded-xl focus-visible:outline-2 focus-visible:outline-ring"
  const smartlinkAction = publicSmartlinkHref ? (
    <Button
      asChild
      size="icon-sm"
      variant={tile ? "ghost" : "default"}
      className={tile ? cn(COVER_ACTION_CLASS, "right-2") : "shadow-none hover:shadow-none"}
    >
      <a
        href={publicSmartlinkHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Открыть смартлинк «${title}» в новой вкладке`}
        title="Открыть смартлинк"
      >
        <Link2 className="size-4" aria-hidden />
      </a>
    </Button>
  ) : null

  return (
    <article
      className={cn(
        "relative min-w-0 rounded-xl bg-muted/15 transition-colors hover:bg-muted/25",
        tile
          ? "flex h-full flex-col gap-2 p-2.5"
          : cn("grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 p-3", RELEASE_LIST_COLUMNS),
      )}
    >
      {wizard ? (
        <button
          type="button"
          className={cn(cardTargetClass, "cursor-pointer")}
          aria-label={`${actionLabel ?? "Открыть релиз"} «${title}»`}
          disabled={continueBusy}
          onClick={() => void goWizardOrBlock()}
        />
      ) : (
        <Link href={href} className={cardTargetClass} aria-label={`Открыть релиз «${title}»`} prefetch={false} />
      )}
      <div className={cn(
        "relative overflow-hidden rounded-lg bg-muted",
        tile ? "aspect-square w-full" : "size-14 self-start @min-[980px]:size-16 @min-[980px]:self-center",
      )}>
        {coverInner}
        {tile && canPromote && !showWizardCta ? (
          <Button asChild size="icon-sm" variant="ghost" className={cn(COVER_ACTION_CLASS, "left-2")}>
            <Link href="/cabinet/promotion" aria-label={`Продвижение релиза «${title}»`} title="Продвижение">
              <Megaphone className="size-4" aria-hidden />
            </Link>
          </Button>
        ) : null}
        {tile ? smartlinkAction : null}
      </div>

      <div className="min-w-0">
        <p className="truncate text-sm font-semibold leading-tight" title={title}>
          {title}
        </p>
        <p className={cn("mt-1 truncate text-xs text-foreground/75", !tile && "@min-[980px]:hidden")} title={artist}>
          {artist}
        </p>
        {!tile && kindMeta ? (
          <p className="mt-1 truncate text-xs text-muted-foreground">{kindMeta}</p>
        ) : null}
      </div>

      {!tile ? (
        <>
          <p className="hidden truncate text-sm text-foreground/80 @min-[980px]:block" title={artist}>
            <span className="sr-only">Артист </span>{artist}
          </p>
          <p className="hidden truncate text-sm tabular-nums text-foreground/80 @min-[980px]:block" title={release.upc}>
            <span className="sr-only">UPC </span>{release.upc || "—"}
          </p>
        </>
      ) : null}

      <div className={cn(
        "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1",
        !tile && "col-start-2 @min-[980px]:contents",
      )}>
        <div className="min-w-0">{statusNode}</div>
        <p className="text-xs tabular-nums text-foreground/75">
          <span className="sr-only">Дата релиза </span>
          {formattedDate ? <time dateTime={release.releaseDate}>{formattedDate}</time> : "—"}
        </p>
        {!tile && release.upc ? (
          <p className="break-all text-xs tabular-nums text-muted-foreground @min-[980px]:hidden">UPC {release.upc}</p>
        ) : null}
      </div>

      <div
        className={cn(
          "pointer-events-none z-20 flex min-w-0 items-center gap-1.5 [&_a]:pointer-events-auto [&_button]:pointer-events-auto",
          tile
            ? "mt-auto min-h-8 justify-between"
            : "col-start-2 flex-wrap justify-end @min-[980px]:col-auto @min-[980px]:grid @min-[980px]:grid-cols-[minmax(0,1fr)_2rem_2rem]",
        )}
      >
        <div className="min-w-0">
          {showWizardCta ? (
            <Button
              type="button"
              size="sm"
              disabled={continueBusy}
              className={cn(
                "h-8 max-w-full px-2 text-xs shadow-none hover:shadow-none",
                !tile && "@min-[980px]:w-full @min-[980px]:text-sm",
                showFixAction &&
                  "border-0 bg-amber-500 text-zinc-950 hover:bg-amber-400 focus-visible:ring-amber-400",
                showPayAction && "shadow-none",
                showContinueAction && "shadow-none",
              )}
              onClick={() => void goWizardOrBlock()}
            >
              {continueBusy ? <Spinner className="mr-1.5 h-4 w-4" /> : null}
              {actionLabel}
            </Button>
          ) : !tile && canPromote ? (
            <Button
              size="sm"
              className={cn(
                "h-8 max-w-full gap-1.5 px-2 text-xs shadow-none hover:shadow-none",
                "@min-[980px]:w-full @min-[980px]:text-sm",
              )}
              asChild
            >
              <Link href="/cabinet/promotion">
                <Megaphone className="hidden size-4 @min-[520px]:block" aria-hidden />
                Продвижение
              </Link>
            </Button>
          ) : null}
        </div>

        {!tile ? smartlinkAction ?? <span className="hidden @min-[980px]:block" aria-hidden /> : null}

        <div className={cn("flex size-8 shrink-0 items-center justify-center", !hasMenu && (tile ? "hidden" : "hidden @min-[980px]:flex"))}>
          {hasMenu ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 border-0 bg-muted/25 hover:bg-muted/40"
                  aria-label="Ещё действия"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {canRecall ? (
                  <DropdownMenuItem
                    disabled={recalling}
                    onSelect={() => setRecallConfirmOpen(true)}
                  >
                    <Undo2 className="mr-2 h-4 w-4" />
                    Редактировать
                  </DropdownMenuItem>
                ) : null}
                {canShowSmartlink ? (
                  <DropdownMenuItem asChild>
                    <Link href={smartlinkEditHref}>
                      <Link2 className="mr-2 h-4 w-4" />
                      {release.smartlinkSlug ? "Настроить смартлинк" : "Создать смартлинк"}
                    </Link>
                  </DropdownMenuItem>
                ) : null}
                {showAiAnalysis ? (
                  <DropdownMenuItem onSelect={() => setAiOpen(true)}>AI-анализ</DropdownMenuItem>
                ) : null}
                {canDelete ? (
                  <>
                    {(canRecall || canShowSmartlink || showAiAnalysis) && <DropdownMenuSeparator />}
                    <DropdownMenuItem
                      disabled={deleting}
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setConfirmOpen(true)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Удалить
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>

        {canDelete ? (
          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Удалить черновик?</AlertDialogTitle>
                <AlertDialogDescription>
                  Релиз "{release.title || "Без названия"}" будет удалён полностью вместе с обложкой и
                  аудиофайлами. Это действие нельзя отменить.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={deleting}>Отмена</AlertDialogCancel>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                >
                  {deleting ? <Spinner className="mr-1 h-4 w-4" /> : null}
                  Удалить
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null}

        {canRecall ? (
          <AlertDialog open={recallConfirmOpen} onOpenChange={setRecallConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Вернуть на редактирование?</AlertDialogTitle>
                <AlertDialogDescription>
                  Релиз "{release.title || "Без названия"}" снимется с модерации. Вы сможете внести
                  правки и отправить снова. Если модератор уже взял релиз в работу, вернуть его будет
                  нельзя.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={recalling}>Отмена</AlertDialogCancel>
                <Button type="button" disabled={recalling} onClick={() => void handleRecall()}>
                  {recalling ? <Spinner className="mr-1 h-4 w-4" /> : null}
                  Редактировать
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null}

        {showAiAnalysis ? (
          <AiAnalysisDialog
            open={aiOpen}
            onOpenChange={setAiOpen}
            title={release.title || undefined}
            text={aiAnalysis}
          />
        ) : null}

        {showModerationStatusClick ? (
          <Dialog open={moderationOpen} onOpenChange={setModerationOpen}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Комментарий модерации</DialogTitle>
                <DialogDescription className="text-left">
                  {release.title ? `По релизу "${release.title}"` : "Комментарий по релизу"}
                </DialogDescription>
              </DialogHeader>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                {moderationNote || "Модератор пока не оставил комментарий."}
              </p>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>
    </article>
  )
}
