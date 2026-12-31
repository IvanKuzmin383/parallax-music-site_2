"use client"

import { useCallback, useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { AnnouncementBody } from "@/components/announcement-body"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

import type { CabinetAnnouncement } from "@/lib/cabinet-announcements"

/** Колокольчик и окно при входе используют один список. Поздние новости не прерывают работу. */
export function usePendingNews() {
  const [news, setNews] = useState<CabinetAnnouncement[]>([])
  const [initialIds, setInitialIds] = useState<Set<string> | null>(null)
  const pending = useRef<Promise<void> | null>(null)
  const dismissed = useRef(new Set<string>())

  const loadPending = useCallback(() => {
    if (pending.current) return pending.current
    pending.current = fetch("/api/cabinet/announcements", { credentials: "include" })
      .then(async res => {
        if (res.status === 401 || res.status === 404) setNews([])
        if (!res.ok) {
          setInitialIds(ids => ids ?? new Set<string>())
          return
        }
        const data = await res.json() as { announcements: CabinetAnnouncement[] }
        const list = data.announcements.filter(item => !dismissed.current.has(item.id))
        setNews(list)
        setInitialIds(ids => ids ?? new Set(list.map(item => item.id)))
      })
      .catch(() => {
        // При следующем опросе обновим список, уже загруженные новости сохраняем.
        setInitialIds(ids => ids ?? new Set<string>())
      })
      .finally(() => { pending.current = null })
    return pending.current
  }, [])

  const dismissNews = useCallback(async (announcementId: string) => {
    try {
      const res = await fetch("/api/cabinet/announcements/dismiss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ announcementId }),
      })
      if (!res.ok && res.status !== 404) throw new Error()
      dismissed.current.add(announcementId)
      setNews(items => items.filter(item => item.id !== announcementId))
    } catch {
      toast.error("Не удалось отметить новость прочитанной. Попробуйте ещё раз.")
    }
  }, [])

  return { news, loadPending, dismissNews, current: news.find(item => initialIds?.has(item.id)) }
}

export function CabinetAnnouncementsHost({
  current, dismissNews,
}: {
  current?: CabinetAnnouncement
  dismissNews: (id: string) => Promise<void>
}) {
  const [dismissing, setDismissing] = useState(false)
  const handleOk = async () => {
    if (!current || dismissing) return
    setDismissing(true)
    try {
      await dismissNews(current.id)
    } finally {
      setDismissing(false)
    }
  }

  if (!current) return null

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        key={current.id}
        showCloseButton={false}
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        className="sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{current.title}</DialogTitle>
          <DialogDescription asChild>
            <AnnouncementBody
              body={current.body}
              className="text-left pt-2 text-sm text-foreground"
            />
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => void handleOk()} disabled={dismissing}>
            Ок
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
