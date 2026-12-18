"use client"

import { useState, type ReactElement } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useCabinetSubscription } from "@/components/cabinet/subscription/cabinet-subscription-provider"
import { getReleaseUploadStartBlockReason } from "@/lib/cabinet-upload-start-guard"
import { UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED } from "@/lib/cabinet-upload-subscription-client"

export function ReleaseRecallDialog({
  releaseId,
  title,
  wizardStep,
  open,
  onOpenChange,
  trigger,
}: {
  releaseId: string
  title: string
  wizardStep?: number | null
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger?: ReactElement
}) {
  const [recalling, setRecalling] = useState(false)
  const router = useRouter()
  const { handleUploadBlock } = useCabinetSubscription()

  async function handleRecall() {
    if (recalling) return
    setRecalling(true)
    try {
      const block = await getReleaseUploadStartBlockReason()
      if (block) {
        onOpenChange(false)
        handleUploadBlock(block || UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED)
        return
      }
      const id = encodeURIComponent(releaseId)
      const response = await fetch(`/api/cabinet/releases/${id}/recall`, {
        method: "POST",
        credentials: "include",
      })
      const data = (await response.json().catch(() => ({}))) as {
        error?: string
        release?: { wizardStep?: number }
      }
      if (!response.ok) {
        toast.error(data.error ?? "Не удалось вернуть на редактирование")
        return
      }
      toast.success("Релиз возвращён на редактирование")
      onOpenChange(false)
      const step = data.release?.wizardStep ?? wizardStep ?? 1
      router.push(`/cabinet/upload/${id}?step=${step}`)
    } catch {
      toast.error("Не удалось вернуть на редактирование")
    } finally {
      setRecalling(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => {
      if (!recalling) onOpenChange(next)
    }}>
      {trigger ? <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger> : null}
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Вернуть на редактирование?</AlertDialogTitle>
          <AlertDialogDescription>
            Релиз «{title || "Без названия"}» снимется с модерации. После правок его можно будет
            отправить снова. Если модератор уже взял релиз в работу, вернуть его не получится.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={recalling}>Отмена</AlertDialogCancel>
          <Button type="button" disabled={recalling} onClick={() => void handleRecall()}>
            {recalling ? <Spinner className="size-4" /> : null}
            Редактировать
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
