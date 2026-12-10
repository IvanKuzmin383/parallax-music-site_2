"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SmartlinkAnalyticsPanel } from "@/components/cabinet/smartlink/smartlink-analytics-panel"

type SmartlinkAnalyticsPageProps = {
  backHref: string
  backLabel: string
  title: string
  subtitle?: string | null
  apiPath: string
  exportPath: string
}

export function SmartlinkAnalyticsPage({
  backHref,
  backLabel,
  title,
  subtitle,
  apiPath,
  exportPath,
}: SmartlinkAnalyticsPageProps) {
  return (
    <div className="flex w-full min-w-0 max-w-none flex-col gap-6 pb-10">
      <div className="space-y-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2 h-8 w-fit text-sm">
          <Link href={backHref}>
            <ArrowLeft className="mr-1 h-4 w-4" />
            {backLabel}
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Аналитика</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{title}</span>
            {subtitle ? (
              <>
                <span className="mx-1.5 text-muted-foreground/50">·</span>
                {subtitle}
              </>
            ) : null}
          </p>
        </div>
      </div>

      <SmartlinkAnalyticsPanel apiPath={apiPath} exportPath={exportPath} />
    </div>
  )
}
