"use client"

import { use, useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { SmartlinkAnalyticsPage } from "@/components/cabinet/smartlink/smartlink-analytics-page"

type Meta = {
  title: string
  artistName: string
  slug: string
}

export default function ToolsSmartlinkAnalyticsRoute({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = use(params)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(`/api/cabinet/tools/smartlinks/${encodeURIComponent(id)}`, {
          credentials: "include",
          cache: "no-store",
        })
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null
          throw new Error(body?.error || "Смартлинк не найден")
        }
        const data = (await res.json()) as {
          title?: string
          artistName?: string
          slug?: string
        }
        if (cancelled) return
        setMeta({
          title: data.title?.trim() || "Смартлинк",
          artistName: data.artistName?.trim() || "",
          slug: data.slug?.trim() || "",
        })
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Ошибка загрузки")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id])

  if (error) {
    return <p className="text-sm text-destructive">{error}</p>
  }

  if (!meta) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Загрузка...
      </div>
    )
  }

  return (
    <SmartlinkAnalyticsPage
      backHref={`/cabinet/tools/smartlinks/${id}`}
      backLabel="К конструктору"
      title={meta.title}
      subtitle={meta.artistName || (meta.slug ? `/s/${meta.slug}` : null)}
      apiPath={`/api/cabinet/tools/smartlinks/${encodeURIComponent(id)}/analytics`}
      exportPath={`/api/cabinet/tools/smartlinks/${encodeURIComponent(id)}/analytics/export`}
    />
  )
}
