"use client"

import { useCallback, useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, ArrowUpRight, BarChart3, ExternalLink, Link2, Loader2, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog"
import { PageHeader } from "@/components/cabinet/shared/page-header"
import { smartlinkPublicUrl } from "@/lib/smartlink-public-origin"
import { TOOLS_SMARTLINK_ACTIVE_DAYS } from "@/lib/tools-smartlink-pricing"
import { cn } from "@/lib/utils"
import { SmartlinkReleasePicker } from "./smartlink-release-picker"

type ListItem = {
  id: string
  slug: string
  title: string
  artistName: string
  status: string
  isReleaseBound: boolean
  paidUntil: string | null
  publicPath: string
  publicUrl?: string | null
  isPublic: boolean
  coverUrl: string | null
  updatedAt: string
  views7d?: number
  clicks7d?: number
}

const STATUS_LABEL: Record<string, string> = {
  draft: "Черновик",
  active: "Активен",
  expired: "Истёк",
  disabled: "Выключен",
}

const choiceClass = "cabinet-panel group flex min-w-0 items-center gap-3 rounded-xl p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
const artworkClass = "size-12 shrink-0 motion-safe:transition-transform motion-safe:group-hover:-rotate-3 motion-safe:group-hover:scale-105 sm:size-14"

type EditorRequest = { fromReleaseId: string } | { title: ""; artistName: "" }
type SmartlinkList = { items: ListItem[]; priceRub: number | null }

// Старые смартлинки, импортированные из релиза, открываются в редакторе инструментов.
const editorPathPattern = /^\/cabinet\/(?:distribution\/music\/[\w-]+\/smartlink|tools\/smartlinks\/[\w-]+)$/

export function ToolsSmartlinksClient() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [opening, setOpening] = useState<(EditorRequest & { controller: AbortController }) | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [list, setList] = useState<SmartlinkList | null>(null)
  const items = list?.items
  const priceRub = list?.priceRub

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/cabinet/tools/smartlinks", { credentials: "include", cache: "no-store", signal })
      if (!res.ok) throw new Error()
      const data = (await res.json()) as SmartlinkList
      if (signal?.aborted) return
      if (!Array.isArray(data.items)) throw new Error()
      setList({
        items: data.items,
        priceRub: data.priceRub != null && Number.isFinite(data.priceRub) && data.priceRub > 0 ? data.priceRub : null,
      })
    } catch {
      if (!signal?.aborted) setList(null)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) void load(controller.signal)
    })
    return () => controller.abort()
  }, [load])

  const reload = () => {
    setLoading(true)
    void load()
  }

  const openEditor = async (input: EditorRequest) => {
    if (opening) return
    const controller = new AbortController()
    setOpening({ ...input, controller })
    try {
      const res = await fetch("/api/cabinet/tools/smartlinks", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: controller.signal,
      })
      const data = (await res.json()) as { id?: string; editorPath?: string; error?: string }
      if (controller.signal.aborted) return
      if (!res.ok) {
        toast.error(data.error || "Не удалось открыть редактор")
        setOpening(null)
        return
      }
      if ("fromReleaseId" in input) {
        if (!data.editorPath || !editorPathPattern.test(data.editorPath)) throw new Error()
        router.push(data.editorPath)
      } else {
        if (!data.id) throw new Error()
        router.push(`/cabinet/tools/smartlinks/${encodeURIComponent(data.id)}`)
      }
    } catch {
      if (controller.signal.aborted) return
      toast.error("Не удалось открыть редактор")
      setOpening(null)
    }
  }

  const togglePicker = (open: boolean) => {
    if (!open && opening && "fromReleaseId" in opening) {
      opening.controller.abort()
      setOpening(null)
    }
    setPickerOpen(open)
  }

  const remove = async (id: string) => {
    if (!confirm("Удалить смартлинк?")) return
    const res = await fetch(`/api/cabinet/tools/smartlinks/${id}`, {
      method: "DELETE",
      credentials: "include",
    })
    if (!res.ok) {
      toast.error("Не удалось удалить")
      return
    }
    toast.success("Удалено")
    reload()
  }

  return (
    <div className="@container w-full space-y-6">
      <div className="space-y-3">
        <Link
          href="/cabinet/tools"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          К инструментам
        </Link>
        <PageHeader
          title="Смартлинки"
          className="mb-0 sm:mb-0 [&_p]:max-w-none"
          description="Обложка, отрывок и ссылки на музыкальные площадки на одной странице"
        />
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Создать смартлинк</h2>
        <div className="grid gap-3 @min-[740px]:grid-cols-2">
          <Dialog open={pickerOpen} onOpenChange={togglePicker}>
            <DialogTrigger asChild>
              <button type="button" className={choiceClass} data-interactive disabled={!!opening}>
                <Image unoptimized src="/marketing/home-icons/music-release.webp" width={56} height={56} alt="" className={artworkClass} />
                <span className="flex-1 space-y-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold">Из моих релизов</span>
                    <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      Бесплатно
                    </span>
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    По одной ссылке на каждый релиз в Parallax Music с этапа модерации. Подписка не нужна.
                  </span>
                </span>
                <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
              </button>
            </DialogTrigger>
            <DialogContent className="flex max-h-[85dvh] flex-col overflow-y-auto rounded-2xl p-4 sm:max-w-xl sm:p-6">
              <SmartlinkReleasePicker
                pendingId={opening && "fromReleaseId" in opening ? opening.fromReleaseId : undefined}
                onSelect={(fromReleaseId) => void openEditor({ fromReleaseId })}
              />
            </DialogContent>
          </Dialog>
          <button
            type="button"
            className={choiceClass}
            data-interactive
            onClick={() => void openEditor({ title: "", artistName: "" })}
            disabled={!!opening || loading || priceRub == null}
          >
            <Image unoptimized src="/marketing/home-icons/smartlinks.webp" width={56} height={56} alt="" className={artworkClass} />
            <span className="flex-1 space-y-1">
              <span className="block font-semibold">Для стороннего релиза</span>
              <span className="block text-sm font-medium">
                {loading ? "Загружаем цену…" : priceRub == null ? "Цена недоступна" :
                  `${priceRub.toLocaleString("ru-RU")} ₽ за ссылку на ${TOOLS_SMARTLINK_ACTIVE_DAYS} дней`}
              </span>
              <span className="block text-sm text-muted-foreground">Сначала откроется черновик. Оплата при публикации.</span>
            </span>
            {opening && "title" in opening ? <Loader2 aria-hidden className="size-4 shrink-0 animate-spin" /> :
              <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />}
          </button>
        </div>
      </section>

      {!loading && priceRub == null && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          {items ? "Не удалось загрузить цену публикации" : "Не удалось загрузить смартлинки и цену публикации"}
          <Button type="button" variant="outline" size="sm" onClick={reload}>Повторить</Button>
        </div>
      )}
      {!loading && items && items.length > 0 && (
        <h2 className="mb-3 text-base font-semibold">Смартлинки из «Инструментов»</h2>
      )}
      {loading ? (
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Загрузка…
        </div>
      ) : !items ? null : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-8 text-center">
          <Link2 className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="font-medium">Пока нет смартлинков для сторонних релизов</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Чтобы настроить бесплатный смартлинк, выберите «Из моих релизов».
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card/40 p-3 sm:p-4"
            >
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                {item.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.coverUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <Link2 className="h-5 w-5 text-muted-foreground" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate font-medium">{item.title || "Без названия"}</p>
                <p className="truncate text-sm text-muted-foreground">{item.artistName || "-"}</p>
                <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {item.isReleaseBound ? "Из релиза Parallax Music" : "Сторонний релиз"}
                  {" · "}
                  <span
                    className={cn(
                      "font-medium",
                      item.isPublic ? "text-emerald-500" : "text-amber-500"
                    )}
                  >
                    {STATUS_LABEL[item.status] ?? item.status}
                  </span>
                  {" · "}
                  {item.publicUrl ?? smartlinkPublicUrl(item.slug)}
                  {(item.views7d ?? 0) > 0 || (item.clicks7d ?? 0) > 0 ? (
                    <>
                      {" · "}
                      {(item.views7d ?? 0).toLocaleString("ru-RU")} просм. /{" "}
                      {(item.clicks7d ?? 0).toLocaleString("ru-RU")} кл. за 7 дн.
                    </>
                  ) : null}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {item.isPublic ? (
                  <Button size="sm" variant="outline" asChild>
                    <a
                      href={item.publicUrl ?? item.publicPath}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink className="mr-1.5 h-4 w-4" />
                      Открыть
                    </a>
                  </Button>
                ) : null}
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/cabinet/tools/smartlinks/${item.id}/analytics`}>
                    <BarChart3 className="mr-1.5 h-4 w-4" />
                    Аналитика
                  </Link>
                </Button>
                <Button size="sm" asChild>
                  <Link href={`/cabinet/tools/smartlinks/${item.id}`}>Редактировать</Link>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive"
                  aria-label={`Удалить смартлинк ${item.title || item.slug}`}
                  onClick={() => void remove(item.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
