"use client"

import { useMemo, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { ChevronRight, Disc3, Loader2, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useCabinetReleases } from "@/lib/cabinet/hooks/use-cabinet-releases"
import { isReleaseSmartlinkEligible } from "@/lib/smartlink-track-visibility"

type SmartlinkReleasePickerProps = {
  pendingId?: string
  onSelect: (id: string) => void
}

export function SmartlinkReleasePicker({ pendingId, onSelect }: SmartlinkReleasePickerProps) {
  const { releases, loading, error, reload } = useCabinetReleases("index")
  const [query, setQuery] = useState("")
  const eligible = useMemo(() => {
    const seen = new Set<string>()
    return releases.filter(({ id, kind, releaseStatus }) => {
      if (!id || seen.has(id) || kind === "draft" || !isReleaseSmartlinkEligible(releaseStatus ?? "")) return false
      seen.add(id)
      return true
    })
  }, [releases])
  const results = useMemo(() => {
    if (!query.trim()) return eligible
    const words = query.trim().toLowerCase().split(/\s+/)
    return eligible.filter((release) => {
      const text = `${release.title} ${release.artist}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
  }, [eligible, query])

  return (
    <>
      <DialogHeader className="pr-6 text-left">
        <DialogTitle>Выберите релиз</DialogTitle>
        <DialogDescription>
          Для каждого релиза доступен один бесплатный смартлинк. Если он уже есть, откроются его настройки.
        </DialogDescription>
      </DialogHeader>
      {loading ? (
        <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 aria-hidden className="size-4 animate-spin" /> Загружаем релизы…
        </p>
      ) : error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
          Не удалось загрузить релизы
          <Button size="sm" variant="outline" onClick={() => void reload()}>Повторить</Button>
        </div>
      ) : eligible.length === 0 ? (
        <div className="cabinet-panel rounded-xl p-5 text-center">
          <Disc3 aria-hidden className="mx-auto mb-2 size-7 text-muted-foreground" />
          <p className="font-medium">Пока нет подходящих релизов</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Релиз появится здесь, когда вы отправите его на модерацию в Parallax Music.
          </p>
          <Button asChild className="mt-4" variant="outline">
            <Link href="/cabinet/distribution/music">К моим релизам</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              disabled={!!pendingId}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Поиск по названию релиза или артисту"
              placeholder="Название релиза или артист"
              className="h-10 pl-9"
            />
          </div>
          {results.length ? (
            <ul className="cabinet-sidebar-scroll -mx-1 min-h-0 space-y-1 overflow-y-auto overscroll-contain px-1">
              {results.map((release) => (
                <li key={release.id}>
                  <button
                    type="button"
                    disabled={!!pendingId}
                    onClick={() => onSelect(release.id)}
                    className="cabinet-panel flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    data-interactive
                  >
                    {release.coverUrl ? (
                      <Image unoptimized src={release.coverUrl} width={44} height={44} alt="" className="size-11 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-muted">
                        <Disc3 aria-hidden className="size-5 text-muted-foreground" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{release.title || "Без названия"}</span>
                      <span className="block truncate text-xs text-muted-foreground">{release.artist}</span>
                      <span className="block text-xs text-muted-foreground sm:hidden">{release.status}</span>
                    </span>
                    <span className="hidden text-xs text-muted-foreground sm:block">{release.status}</span>
                    {pendingId === release.id ? (
                      <Loader2 aria-label="Открываем редактор" className="size-4 shrink-0 animate-spin" />
                    ) : (
                      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="py-4 text-center text-sm text-muted-foreground">
              Релизов по этому запросу нет
            </p>
          )}
        </>
      )}
    </>
  )
}
