"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, Check, Copy, Pencil } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { SMARTLINK_PLATFORMS, PLATFORM_ICON_SRC, type PlatformLinks, type PlatformLinkKey } from "@/lib/smartlink-platforms"
import { smartlinkPublicUrl } from "@/lib/smartlink-public-origin"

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
      className="h-5 w-5 shrink-0 rounded-sm object-contain"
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

export function ReleasePlatformMeta({
  smartlinkSlug,
  platformLinks,
  smartlinkEditHref,
  smartlinkLabel,
}: {
  smartlinkSlug?: string | null
  platformLinks?: PlatformLinks | null
  smartlinkEditHref: string
  smartlinkLabel: string
}) {
  const [smartlinkUrl, setSmartlinkUrl] = useState<string | null>(null)

  useEffect(() => {
    const slug = smartlinkSlug?.trim()
    setSmartlinkUrl(slug ? smartlinkPublicUrl(slug) : null)
  }, [smartlinkSlug])

  const linkedPlatforms = SMARTLINK_PLATFORMS.filter((platform) =>
    Boolean(platformLinks?.[platform.key]?.trim())
  )

  return (
    <section className="min-w-0 space-y-3">
      <h2 className="text-sm font-semibold">Где слушать</h2>
      {linkedPlatforms.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ссылок на площадки пока нет</p>
      ) : (
        <ul className="space-y-0.5">
          {linkedPlatforms.map((platform) => {
            const url = platformLinks?.[platform.key]?.trim() || ""
            return (
              <li key={platform.key}>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-9 items-center gap-2.5 rounded-md px-2 py-1 text-sm hover:bg-muted/30"
                >
                  <PlatformGlyph platformKey={platform.key} />
                  <span className="flex-1">{platform.label}</span>
                  <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                </a>
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {smartlinkUrl ? (
          <Button asChild size="sm" variant="ghost">
            <a href={smartlinkUrl} target="_blank" rel="noopener noreferrer">
              Открыть смартлинк <ArrowUpRight className="size-3.5" aria-hidden />
            </a>
          </Button>
        ) : null}
        <Button asChild size="sm" variant={smartlinkSlug || linkedPlatforms.length ? "outline" : "default"}>
          <Link href={smartlinkEditHref}>
            <Pencil className="size-3.5" aria-hidden />
            {smartlinkSlug ? "Редактировать смартлинк" : smartlinkLabel}
          </Link>
        </Button>
      </div>
    </section>
  )
}
