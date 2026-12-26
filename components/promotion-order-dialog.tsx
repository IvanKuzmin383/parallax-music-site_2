"use client"

import { useState } from "react"
import { Check, Copy, Mail } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useI18n } from "@/lib/i18n-context"
import { PARALLAX_EMAIL, PARALLAX_VK_URL, parallaxTelegramConsultHref } from "@/lib/parallax-contacts"

function TelegramIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M22 2L11 13" />
      <path d="M22 2l-7 20-4-9-9-4 20-7z" />
    </svg>
  )
}

function VkIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M15.684 0H8.316C1.592 0 0 1.592 0 8.316v7.368C0 22.408 1.592 24 8.316 24h7.368C22.408 24 24 22.408 24 15.684V8.316C24 1.592 22.391 0 15.684 0zm3.692 17.123h-1.744c-.66 0-.864-.525-2.05-1.727-1.033-1.01-1.49-1.135-1.744-1.135-.356 0-.458.102-.458.593v1.575c0 .424-.135.678-1.253.678-1.846 0-3.896-1.118-5.335-3.202C4.624 10.857 4.03 8.57 4.03 8.096c0-.254.102-.491.593-.491h1.744c.44 0 .61.203.78.678.847 2.462 2.253 4.624 2.836 4.624.22 0 .322-.102.322-.66V9.721c-.068-1.186-.695-1.287-.695-1.71 0-.203.17-.407.44-.407h2.744c.373 0 .508.203.508.643v3.473c0 .372.17.508.271.508.22 0 .407-.136.813-.542 1.254-1.406 2.154-3.574 2.154-3.574.119-.254.322-.491.763-.491h1.744c.525 0 .644.27.525.643-.22 1.017-2.354 4.031-2.354 4.031-.203.339-.271.508 0 .847.203.271.847 1.017 1.287 1.677.847 1.186 1.49 2.186 1.662 2.677.17.491-.085.744-.576.744z" />
    </svg>
  )
}

type PromotionOrderDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  prefillMessage: string
  title?: string
  description?: string
}

export function PromotionOrderDialog({
  open,
  onOpenChange,
  prefillMessage,
  title,
  description,
}: PromotionOrderDialogProps) {
  const { t } = useI18n()
  const dialog = t.promotionLanding.orderDialog
  const [emailCopied, setEmailCopied] = useState(false)

  const copyLabel = emailCopied ? dialog.emailCopied : dialog.copyEmail

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(PARALLAX_EMAIL)
      toast.success(dialog.emailCopied)
      setEmailCopied(true)
      window.setTimeout(() => setEmailCopied(false), 2000)
    } catch {
      toast.error(dialog.emailCopyError)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-sm p-4 sm:max-w-sm sm:p-5">
        <DialogHeader className="text-left">
          <DialogTitle className="pr-6 leading-snug">{title ?? dialog.title}</DialogTitle>
          <DialogDescription>{description ?? dialog.description}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <Button asChild className="tracking-normal shadow-none hover:shadow-none has-[>svg]:px-2">
            <a href={parallaxTelegramConsultHref(prefillMessage)} target="_blank" rel="noopener noreferrer" aria-label={dialog.telegram}>
              <TelegramIcon size={16} />
              {t.hero.consultTelegram}
            </a>
          </Button>
          <Button asChild variant="outline" className="tracking-normal has-[>svg]:px-2">
            <a href={PARALLAX_VK_URL} target="_blank" rel="noopener noreferrer" aria-label={dialog.vk}>
              <VkIcon size={16} />
              {t.hero.consultVk}
            </a>
          </Button>
          <div className="col-span-2 flex items-center justify-between gap-1 rounded-lg bg-muted/50 py-1 pl-2 pr-1 sm:pl-3">
            <a
              href={`mailto:${PARALLAX_EMAIL}`}
              className="flex items-center gap-2 whitespace-nowrap text-xs font-medium transition-colors hover:text-primary min-[360px]:text-sm"
            >
              <Mail className="hidden size-4 shrink-0 text-muted-foreground min-[375px]:block" aria-hidden />
              {PARALLAX_EMAIL}
            </a>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={copyLabel}
              title={copyLabel}
              onClick={() => void handleCopyEmail()}
            >
              {emailCopied ? (
                <Check className="size-4 text-emerald-500" aria-hidden />
              ) : (
                <Copy className="size-4" aria-hidden />
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
