"use client"

import { useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { Link2, Megaphone, MoreHorizontal, Music, Trash2, Undo2 } from "lucide-react"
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
  releaseStatusHint,
} from "@/lib/cabinet/adapters/map-track-to-release"
import { releaseDetailHref } from "@/lib/cabinet/release-presenters"
import {
  AiAnalysisBadge,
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
  // Только реальный статус draft - не kind "draft" (туда попадают awaiting_payment и др.).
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
  return (
    release.releaseStatus === "released" ||
    release.status === "Выпущен"
  )
}

/** Статусы, где можно включить бесплатный промо-смартлинк до релиза. */
function isPromoSmartlinkEligible(release: ReleaseView): boolean {
  const s = release.releaseStatus ?? ""
  if (
    s === "on_moderation" ||
    s === "sent_to_platforms" ||
    s === "approved_by_platforms"
  ) {
    return true
  }
  const label = release.status.toLowerCase()
  return (
    (label.includes("модерац") && !label.includes("доработ")) ||
    label.includes("площадк") ||
    label.includes("отправл")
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
  const actionLabel = wizard ? releaseContinueLabel(release) : "Открыть"
  const primary = actionLabel === "Исправить" || actionLabel === "Оплатить" || actionLabel === "Продолжить"
  const canDelete = isDraftRelease(release)
  const canRecall = isOnModerationRelease(release)
  const router = useRouter()
  const { handleUploadBlock } = useCabinetSubscription()
  const canPromote = isReleasedRelease(release)
  const canShowSmartlink =
    isReleasedRelease(release) || isPromoSmartlinkEligible(release)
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

  const kindParts = kindMeta?.split(" · ") ?? []
  const showModerationStatusClick =
    releaseNeedsRevision(release) || releaseIsRejected(release)
  const moderationNote = release.moderationNote?.trim() || ""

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

  const hasMenu =
    canDelete || canRecall || canPromote || canShowSmartlink || showAiAnalysis

  return (
    <article className="relative flex items-center gap-3 rounded-xl bg-muted/15 p-3 sm:gap-4 sm:p-3.5">
      {showAiAnalysis ? (
        <div className="absolute right-3 top-3 z-10 sm:static sm:order-last sm:self-start sm:pt-0.5">
          <AiAnalysisBadge onClick={() => setAiOpen(true)} />
        </div>
      ) : null}

      {wizard ? (
        <button
          type="button"
          disabled={continueBusy}
          onClick={() => void goWizardOrBlock()}
          className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-muted text-left sm:h-20 sm:w-20"
        >
          {release.coverUrl ? (
            <Image
              src={release.coverUrl}
              alt=""
              fill
              className="object-cover"
              unoptimized
              sizes="80px"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <Music className="h-7 w-7 text-muted-foreground" />
            </div>
          )}
        </button>
      ) : (
        <Link
          href={href}
          className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-muted sm:h-20 sm:w-20"
        >
          {release.coverUrl ? (
            <Image
              src={release.coverUrl}
              alt=""
              fill
              className="object-cover"
              unoptimized
              sizes="80px"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <Music className="h-7 w-7 text-muted-foreground" />
            </div>
          )}
        </Link>
      )}

      <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
        <div className="space-y-1">
          <div>
            {wizard ? (
              <button
                type="button"
                disabled={continueBusy}
                onClick={() => void goWizardOrBlock()}
                className="line-clamp-1 text-left text-sm font-medium leading-tight hover:underline sm:text-base"
              >
                {release.title || "Без названия"}
              </button>
            ) : (
              <Link
                href={href}
                className="line-clamp-1 text-sm font-medium leading-tight hover:underline sm:text-base"
              >
                {release.title || "Без названия"}
              </Link>
            )}
            <p className="text-sm text-muted-foreground truncate">{release.artist || "-"}</p>
          </div>
          {kindMeta ? (
            <p className="text-xs text-muted-foreground">
              {kindParts.length > 1 ? (
                <>
                  <span className="font-medium text-foreground/90">{kindParts[0]}</span>
                  {" · "}
                  {kindParts.slice(1).join(" · ")}
                </>
              ) : (
                kindMeta
              )}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-1.5">
            {showModerationStatusClick ? (
              <button
                type="button"
                onClick={() => setModerationOpen(true)}
                className="inline-flex rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Показать комментарий модерации"
              >
                <StatusBadge
                  status={release.status}
                  kind="generic"
                  withIcon
                  className="cursor-pointer text-[11px] hover:opacity-90"
                />
              </button>
            ) : (
              <StatusBadge status={release.status} kind="generic" withIcon className="text-[11px]" />
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground leading-snug line-clamp-1">
          {releaseStatusHint(release)}
        </p>
      </div>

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
                {release.title
                  ? `По релизу "${release.title}"`
                  : "Комментарий по релизу"}
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
              {moderationNote || "Модератор пока не оставил комментарий."}
            </p>
          </DialogContent>
        </Dialog>
      ) : null}

      <div className="flex shrink-0 items-center justify-end gap-1.5">
        {wizard ? (
          <Button
            type="button"
            size="sm"
            variant={primary ? "default" : "ghost"}
            disabled={continueBusy}
            className={
              primary
                ? "shadow-none hover:shadow-none"
                : "border-0 bg-muted/25 hover:bg-muted/40"
            }
            onClick={() => void goWizardOrBlock()}
          >
            {continueBusy ? <Spinner className="mr-1.5 h-4 w-4" /> : null}
            {actionLabel}
          </Button>
        ) : (
          <Button
            size="sm"
            variant={primary ? "default" : "ghost"}
            className={
              primary
                ? "shadow-none hover:shadow-none"
                : "border-0 bg-muted/25 hover:bg-muted/40"
            }
            asChild
          >
            <Link href={href}>{actionLabel}</Link>
          </Button>
        )}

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
              {canPromote ? (
                <DropdownMenuItem asChild>
                  <Link href="/cabinet/promotion">
                    <Megaphone className="mr-2 h-4 w-4" />
                    Продвижение
                  </Link>
                </DropdownMenuItem>
              ) : null}
              {showAiAnalysis ? (
                <DropdownMenuItem onSelect={() => setAiOpen(true)}>
                  AI-анализ
                </DropdownMenuItem>
              ) : null}
              {canDelete ? (
                <>
                  {(canRecall || canShowSmartlink || canPromote || showAiAnalysis) && (
                    <DropdownMenuSeparator />
                  )}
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
      </div>
    </article>
  )
}
