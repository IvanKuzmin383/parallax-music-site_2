"use client"

import { Check, ChevronDown } from "lucide-react"
import { format } from "date-fns"
import { ru } from "date-fns/locale"
import { StatusBadge } from "@/components/cabinet/shared/status-badge"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { RELEASE_STAGES, type ReleaseStageDates } from "@/lib/cabinet/release-stages"
import { cn } from "@/lib/utils"

interface ReleaseStatusTimelineProps {
  status?: string | null
  label: string
  title: string
  dates?: ReleaseStageDates
}

export function ReleaseStatusTimeline({ status, label, title, dates }: ReleaseStatusTimelineProps) {
  const activeIndex = RELEASE_STAGES.findIndex((step) => step.id === status)
  const badge = <StatusBadge status={label} kind="generic" className="min-w-0 max-w-full shrink whitespace-normal" />
  if (activeIndex < 0) return badge

  const released = status === "released"
  const heading = released ? "История статусов" : "Этапы релиза"

  return (
    <Dialog>
      <DialogTrigger
        aria-label={`${label}. ${heading}`}
        title={heading}
        className="-my-1 inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1 rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {badge}
        <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{title}</DialogDescription>
        </DialogHeader>
        <ol className="pt-1">
          {RELEASE_STAGES.map((step, index) => {
            const current = index === activeIndex
            const completed = index < activeIndex || released
            const date = index <= activeIndex ? dates?.[step.id] : undefined

            return (
              <li
                key={step.id}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "relative flex items-start gap-3 pb-5 text-sm last:pb-0",
                  current ? "font-semibold text-foreground" : "text-muted-foreground",
                )}
              >
                {index < RELEASE_STAGES.length - 1 ? (
                  <span aria-hidden className="absolute top-5 bottom-0 left-2.5 w-px bg-border" />
                ) : null}
                <span className="flex size-5 shrink-0 items-center justify-center" aria-hidden>
                  {completed ? (
                    <Check className="size-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <span className={cn("size-2 rounded-full", current ? "bg-primary ring-4 ring-primary/15" : "border border-muted-foreground")} />
                  )}
                </span>
                <span className="flex flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span>
                    {step.label}
                    {completed ? <span className="sr-only"> (завершено)</span> : null}
                  </span>
                  {date ? (
                    <time dateTime={date} className="whitespace-nowrap text-xs font-normal tabular-nums text-muted-foreground">
                      {format(new Date(date), "d MMM yyyy, HH:mm", { locale: ru })}
                    </time>
                  ) : null}
                </span>
              </li>
            )
          })}
        </ol>
      </DialogContent>
    </Dialog>
  )
}
