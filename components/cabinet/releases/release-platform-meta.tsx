"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, Check, ChevronDown, Copy, Link2, Pencil } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { SMARTLINK_PLATFORMS, PLATFORM_ICON_SRC, type PlatformLinks, type PlatformLinkKey } from "@/lib/smartlink-platforms"
import { smartlinkPublicUrl } from "@/lib/smartlink-public-origin"
import { ARTIST_ACCOUNTS, ARTIST_ACCOUNTS_ID, artistAccessHref } from "@/lib/artist-access"

function CopyField({
  label,
  value,
  emptyText = "-",
}: {
  label: string
  value: string | null | undefined
  emptyText?: string
}) {
  const [copied, setCopied] = useState(false)
  const trimmed = value?.trim() || ""
  const canCopy = trimmed.length > 0

  const onCopy = useCallback(async () => {
    if (!canCopy) return
    try {
      await navigator.clipboard.writeText(trimmed)
      setCopied(true)
      toast.success("Скопировано")
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast.error("Не удалось скопировать")
    }
  }, [canCopy, trimmed])

  return (
    <div className="min-w-0 space-y-1">
      <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <div className="flex items-center gap-1.5 min-w-0">
        <p className={cn("min-w-0 text-sm [overflow-wrap:anywhere]", canCopy ? "font-medium" : "text-muted-foreground")}>
          {canCopy ? trimmed : emptyText}
        </p>
        {canCopy ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            onClick={() => void onCopy()}
            aria-label={`Скопировать ${label}`}
            title="Скопировать"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function PlatformGlyph({ platformKey }: { platformKey: PlatformLinkKey }) {
  return (
    <img
      src={PLATFORM_ICON_SRC[platformKey]}
      alt=""
      className={cn(
        "h-5 w-5 shrink-0 rounded-sm object-contain",
        platformKey === "tidal" && "[[data-cabinet-theme=dark]_&]:invert",
      )}
      draggable={false}
    />
  )
}

type ReleaseTechnicalMetadataProps = {
  upc?: string | null
  isrc?: string | null
  genre?: string | null
  territory?: string | null
}

export function ReleaseTechnicalMetadata({
  upc,
  isrc,
  genre,
  territory,
}: ReleaseTechnicalMetadataProps) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
      <CopyField label="UPC" value={upc} />
      <CopyField label="ISRC" value={isrc} />
      <div className="min-w-0 space-y-1">
        <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Жанр</p>
        <p className={cn("text-sm", genre?.trim() ? "font-medium" : "text-muted-foreground")}>
          {genre?.trim() || "-"}
        </p>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Территория</p>
        <p className={cn("text-sm", territory?.trim() ? "font-medium" : "text-muted-foreground")}>
          {territory?.trim() || "-"}
        </p>
      </div>
    </div>
  )
}

export function getReleasePlatformEntries(platformLinks: PlatformLinks) {
  return SMARTLINK_PLATFORMS.flatMap((platform) => {
    const url = platformLinks[platform.key]?.trim()
    return url ? [{ ...platform, url }] : []
  })
}

export function ReleasePlatformList({
  entries,
  className,
}: {
  entries: ReturnType<typeof getReleasePlatformEntries>
  className?: string
}) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">Ссылок на площадки пока нет</p>
  }

  return (
    <ul className={cn("grid gap-x-6", className)}>
      {entries.map((platform) => (
        <li key={platform.key} className="min-w-0 border-b border-border/50">
          <a
            href={platform.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-10 items-center gap-2.5 py-2 text-sm hover:text-primary"
          >
            <PlatformGlyph platformKey={platform.key} />
            <span className="flex-1">{platform.label}</span>
            <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </a>
        </li>
      ))}
    </ul>
  )
}

export function ReleaseArtistAccounts() {
  // Данные релиза приходят после загрузки страницы, когда браузер уже искал якорь.
  useEffect(() => {
    function reveal() {
      if (window.location.hash !== "#" + ARTIST_ACCOUNTS_ID) return
      const panel = document.getElementById(ARTIST_ACCOUNTS_ID)
      if (panel instanceof HTMLDetailsElement) {
        panel.open = true
        panel.scrollIntoView({ block: "nearest" })
      }
    }
    reveal()
    window.addEventListener("hashchange", reveal)
    return () => window.removeEventListener("hashchange", reveal)
  }, [])

  return (
    <details id={ARTIST_ACCOUNTS_ID} className="group/accounts scroll-mt-20 space-y-2 pt-4">
      <summary
        className="cursor-pointer list-none rounded-sm focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
        onClick={() => {
          if (window.location.hash === "#" + ARTIST_ACCOUNTS_ID) {
            window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search)
          }
        }}
      >
        <h2 className="flex items-center gap-2 text-lg font-semibold text-balance">
          Как получить доступ к кабинету артиста
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform group-open/accounts:rotate-180" />
        </h2>
      </summary>
      <ul>
        {ARTIST_ACCOUNTS.map(({ key, name, anchor }) => (
          <li key={key} className="border-b border-border/50 last:border-0">
            <a href={artistAccessHref(anchor)} target="_blank" rel="noopener noreferrer"
              className="group flex min-h-10 flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2 text-sm transition-colors hover:text-primary">
              <span className="inline-flex items-center gap-2.5"><PlatformGlyph platformKey={key} />{name}</span>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground group-hover:text-inherit">
                Инструкция <ArrowUpRight className="size-3.5" aria-hidden />
              </span>
            </a>
          </li>
        ))}
      </ul>
    </details>
  )
}

export function ReleaseSmartlinkAction({
  smartlinkSlug,
  albumSlug,
  smartlinkEditHref,
  smartlinkLabel,
}: {
  smartlinkSlug?: string | null
  albumSlug?: string
  smartlinkEditHref: string
  smartlinkLabel: string
}) {
  const [smartlinkUrl, setSmartlinkUrl] = useState<string | null>(null)

  useEffect(() => {
    const slug = smartlinkSlug?.trim()
    setSmartlinkUrl(slug ? smartlinkPublicUrl(slug) : null)
  }, [smartlinkSlug])

  if (!smartlinkSlug && !albumSlug) {
    return (
      <Button asChild size="sm" className="h-auto min-h-8 max-w-full whitespace-normal py-1 text-left shadow-none hover:shadow-none">
        <Link href={smartlinkEditHref}>
          <Link2 className="size-4" aria-hidden />
          {smartlinkLabel}
        </Link>
      </Button>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="shadow-none hover:shadow-none">
          <Link2 className="size-4" aria-hidden />
          Смартлинк
          <ChevronDown className="size-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {albumSlug && (
          <>
            <DropdownMenuItem asChild>
              <a href={smartlinkPublicUrl(albumSlug)} target="_blank" rel="noopener noreferrer">
                <ArrowUpRight className="size-4" aria-hidden />
                Открыть смартлинк альбома
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={async () => {
              try {
                await navigator.clipboard.writeText(smartlinkPublicUrl(albumSlug))
                toast.success("Ссылка скопирована")
              } catch {
                toast.error("Не удалось скопировать ссылку")
              }
            }}>
              <Copy className="size-4" aria-hidden />
              Скопировать ссылку на альбом
            </DropdownMenuItem>
          </>
        )}
        {smartlinkUrl ? (
          <DropdownMenuItem asChild>
            <a href={smartlinkUrl} target="_blank" rel="noopener noreferrer">
              <ArrowUpRight className="size-4" aria-hidden />
              {albumSlug ? "Открыть смартлинк трека" : "Открыть смартлинк"}
            </a>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem asChild>
          <Link href={smartlinkEditHref}>
            <Pencil className="size-3.5" aria-hidden />
            {albumSlug
              ? smartlinkSlug ? "Редактировать смартлинк трека" : "Создать смартлинк трека"
              : "Редактировать смартлинк"}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
