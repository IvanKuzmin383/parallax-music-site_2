"use client"

import { useState, type MouseEvent, type ReactNode } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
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
  onDeleted,
}: {
  release: ReleaseView
  onDeleted?: () => void
}) {
  const kindMeta = formatReleaseKindMeta(release)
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

  const metaLine = [release.artist?.trim() || null, kindMeta].filter(Boolean).join(" · ")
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

  const openRelease = () => {
    if (wizard) {
      void goWizardOrBlock()
      return
    }
    router.push(href)
  }

  const handleRowActivate = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null
    if (!target) return
    if (target.closest("[data-row-stop]")) return
    openRelease()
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

  const coverClass =
    "relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-muted transition-opacity group-hover:opacity-95"

  const coverInner: ReactNode = release.coverUrl ? (
    <Image
      src={release.coverUrl}
      alt=""
      fill
      className="object-cover"
      unoptimized
      sizes="64px"
    />
  ) : (
    <CoverFallback />
  )

  const statusNode = showModerationStatusClick ? (
    <button
      type="button"
      data-row-stop
      onClick={() => setModerationOpen(true)}
      className="inline-flex rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label="Показать комментарий модерации"
      title={moderationNote || "Комментарий модерации"}
    >
      <StatusBadge
        status={release.status}
        kind="generic"
        withIcon
        className="cursor-pointer text-[11px] hover:opacity-90"
      />
    </button>
  ) : (
    <span title={release.status}>
      <StatusBadge status={release.status} kind="generic" withIcon className="text-[11px]" />
    </span>
  )

  return (
    <article
      role="link"
      tabIndex={0}
      onClick={handleRowActivate}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          const target = e.target as HTMLElement | null
          if (target?.closest("[data-row-stop]")) return
          e.preventDefault()
          openRelease()
        }
      }}
      className={cn(
        "group relative grid cursor-pointer items-center gap-x-3 gap-y-1.5 rounded-xl bg-muted/15 p-3",
        "transition-colors hover:bg-muted/25",
        "grid-cols-[4rem_minmax(0,1fr)_11.25rem]",
        "md:grid-cols-[4rem_minmax(0,1fr)_12rem_11.25rem]",
      )}
    >
      <div className={coverClass}>{coverInner}</div>

      <div className="min-w-0 self-center">
        <p className="line-clamp-1 text-base font-semibold leading-tight text-foreground">
          {release.title || "Без названия"}
        </p>
        {metaLine ? (
          <p className="mt-1 truncate text-[13px] leading-none text-foreground/55">{metaLine}</p>
        ) : null}
        <div className="mt-1.5 md:hidden">{statusNode}</div>
      </div>

      <div className="hidden min-w-0 justify-start md:flex md:items-center">{statusNode}</div>

      <div
        data-row-stop
        className="flex w-full shrink-0 items-center justify-end gap-1.5 self-center md:w-[11.25rem]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex min-w-[8.75rem] justify-end">
          {showWizardCta ? (
            <Button
              type="button"
              size="sm"
              disabled={continueBusy}
              className={cn(
                "h-8 min-w-[8.75rem] shadow-none hover:shadow-none",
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
          ) : canPromote ? (
            <Button
              size="sm"
              className="h-8 min-w-[8.75rem] shadow-none hover:shadow-none"
              asChild
            >
              <Link href="/cabinet/promotion">
                <Megaphone className="h-4 w-4" />
                <span className="hidden sm:inline">Продвижение</span>
              </Link>
            </Button>
          ) : (
            <span className="invisible inline-flex h-8 min-w-[8.75rem]" aria-hidden />
          )}
        </div>

        <div className="flex h-8 w-8 shrink-0 items-center justify-center">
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
                      Смартлинк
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
