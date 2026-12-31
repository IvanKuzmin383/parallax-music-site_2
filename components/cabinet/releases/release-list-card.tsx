"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { format, isValid, parseISO } from "date-fns"
import { Disc3, Link2, Megaphone, MoreHorizontal, Pencil, Trash2, Undo2, Wallet, Wrench } from "lucide-react"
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
import { isReleaseSmartlinkEligible } from "@/lib/smartlink-track-visibility"
import { ReleaseRecallDialog } from "@/components/cabinet/releases/release-recall-dialog"

export type ReleaseListLayout = "list" | "grid"

const RELEASE_LIST_COLUMNS =
  "@min-[980px]:grid-cols-[4rem_minmax(0,1.65fr)_minmax(8rem,0.65fr)_minmax(11rem,0.85fr)_minmax(7rem,0.6fr)_6.75rem]"
const COVER_ACTION_CLASS =
  "absolute z-20 bg-zinc-900/85 text-white/90 ring-1 ring-inset ring-white/20 backdrop-blur-md hover:bg-zinc-800/95 hover:text-white focus-visible:ring-white"
const LIST_ACTION_CLASS = "bg-muted/45 text-foreground/85 hover:bg-muted/85 hover:text-foreground"

export function ReleaseListColumnHeader({ groupTitle }: { groupTitle?: ReactNode }) {
  return (
    <div
      className={cn(
        "gap-x-3 @min-[980px]:grid @min-[980px]:items-baseline @min-[980px]:border-b @min-[980px]:border-border/50 @min-[980px]:px-3 @min-[980px]:pb-2",
        !groupTitle && "hidden",
        RELEASE_LIST_COLUMNS,
      )}
    >
      <div className="col-span-2 min-w-0">
        {groupTitle ?? <span aria-hidden className="cabinet-table-heading">Релиз</span>}
      </div>
      <span aria-hidden className="cabinet-table-heading hidden @min-[980px]:block">UPC</span>
      <span aria-hidden className="cabinet-table-heading hidden @min-[980px]:block">Статус</span>
      <span aria-hidden className="cabinet-table-heading hidden @min-[980px]:block">Дата релиза</span>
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
  groupedByArtist = false,
  menuOpen,
  onMenuOpenChange,
  onDeleted,
}: {
  release: ReleaseView
  layout: ReleaseListLayout
  groupedByArtist?: boolean
  menuOpen: boolean
  onMenuOpenChange: (open: boolean) => void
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
  const WizardActionIcon = showFixAction ? Wrench : showPayAction ? Wallet : Pencil
  const canDelete = isDraftRelease(release)
  const canRecall = isOnModerationRelease(release)
  const router = useRouter()
  const { handleUploadBlock } = useCabinetSubscription()
  const canPromote = isPromoteEligible(release)
  const canShowSmartlink = isReleaseSmartlinkEligible(release.releaseStatus ?? "")
  const smartlinkEditHref = `/cabinet/distribution/music/${release.id}/smartlink`
  const aiAnalysis = release.aiAnalysisText?.trim() || ""
  const showAiAnalysis = hasAiAnalysisText(aiAnalysis)
  const [deleting, setDeleting] = useState(false)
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
  const releaseMenu = hasMenu ? (
    <DropdownMenu modal={false} open={menuOpen} onOpenChange={onMenuOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className={tile ? cn(COVER_ACTION_CLASS, "bottom-2 right-2") : LIST_ACTION_CLASS}
          aria-label="Ещё действия"
          title="Ещё действия"
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 data-[state=closed]:hidden">
        {canRecall ? (
          <DropdownMenuItem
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
  ) : null

  const smartlinkAction = publicSmartlinkHref ? (
    <Button
      asChild
      size="icon-sm"
      variant="ghost"
      className={tile ? cn(COVER_ACTION_CLASS, "right-2 top-2") : LIST_ACTION_CLASS}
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
      data-interactive
      className={cn(
        "cabinet-panel relative min-w-0 rounded-xl transition-colors",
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
          <Button asChild size="icon-sm" variant="ghost" className={cn(COVER_ACTION_CLASS, "left-2 top-2")}>
            <Link href="/cabinet/promotion" aria-label={`Продвижение релиза «${title}»`} title="Продвижение">
              <Megaphone className="size-4" aria-hidden />
            </Link>
          </Button>
        ) : null}
        {tile ? smartlinkAction : null}
        {tile ? releaseMenu : null}
      </div>

      <div className="min-w-0">
        <p className={cn("text-sm font-semibold leading-tight [overflow-wrap:anywhere]", tile && "line-clamp-2")} title={title}>
          {title}
        </p>
        <p className={cn("mt-1 text-xs text-foreground/75 [overflow-wrap:anywhere]", tile && "line-clamp-2", groupedByArtist && "@min-[980px]:hidden")} title={artist}>
          {artist}
        </p>
        {!tile && kindMeta ? (
          <p className="mt-1 truncate text-xs text-muted-foreground">{kindMeta}</p>
        ) : null}
      </div>

      {!tile ? (
        <p className="hidden truncate text-sm tabular-nums text-foreground/80 @min-[980px]:block" title={release.upc}>
          <span className="sr-only">UPC </span>{release.upc || "—"}
        </p>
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

      {!tile ? (
        <div
          role="group"
          aria-label="Действия с релизом"
          className="pointer-events-none z-20 col-start-2 flex min-w-0 flex-wrap items-center justify-end gap-1.5 @min-[980px]:col-auto @min-[980px]:grid @min-[980px]:grid-cols-[repeat(3,2rem)] [&_a]:pointer-events-auto [&_button]:pointer-events-auto"
        >
          {showWizardCta ? (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              disabled={continueBusy}
              className={LIST_ACTION_CLASS}
              aria-label={`${actionLabel} «${title}»`}
              title={actionLabel ?? undefined}
              onClick={() => void goWizardOrBlock()}
            >
              {continueBusy ? <Spinner className="size-4" /> : <WizardActionIcon className="size-4" aria-hidden />}
            </Button>
          ) : canPromote ? (
            <Button asChild size="icon-sm" variant="ghost" className={LIST_ACTION_CLASS}>
              <Link href="/cabinet/promotion" aria-label={`Продвижение релиза «${title}»`} title="Продвижение">
                <Megaphone className="size-4" aria-hidden />
              </Link>
            </Button>
          ) : <span className="hidden @min-[980px]:block" aria-hidden />}

          {smartlinkAction ?? <span className="hidden @min-[980px]:block" aria-hidden />}
          {releaseMenu ?? <span className="hidden @min-[980px]:block" aria-hidden />}
        </div>
      ) : null}

      {canDelete ? (
        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Удалить черновик?</AlertDialogTitle>
              <AlertDialogDescription className="[overflow-wrap:anywhere]">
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
        <ReleaseRecallDialog
          releaseId={release.id}
          title={title}
          wizardStep={release.wizardStep}
          open={recallConfirmOpen}
          onOpenChange={setRecallConfirmOpen}
        />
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
              <DialogDescription className="text-left [overflow-wrap:anywhere]">
                {release.title ? `По релизу "${release.title}"` : "Комментарий по релизу"}
              </DialogDescription>
            </DialogHeader>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
              {moderationNote || "Модератор пока не оставил комментарий."}
            </p>
          </DialogContent>
        </Dialog>
      ) : null}
    </article>
  )
}
