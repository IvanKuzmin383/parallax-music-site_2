"use client"

import { Check, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

const STEPS = [
  { id: "on_moderation", label: "На модерации" },
  { id: "sent_to_platforms", label: "Отправлен агрегатору" },
  { id: "approved_by_platforms", label: "Отправлен на площадки" },
  { id: "released", label: "Выпущен" },
] as const

export function ReleaseStatusTimeline({ status }: { status?: string | null }) {
  const activeIndex = STEPS.findIndex((step) => step.id === status)
  if (activeIndex < 0) return null

  const released = status === "released"

  return (
    <details className="group" open={!released}>
      <summary className={cn(
        "flex min-h-8 cursor-pointer list-none items-center gap-2 hover:text-foreground [&::-webkit-details-marker]:hidden",
        released ? "text-sm font-medium" : "text-lg font-semibold",
      )}>
        {released ? "История статусов" : "Этапы релиза"}
        <ChevronDown className="size-4 text-muted-foreground group-open:rotate-180" aria-hidden />
      </summary>
      <ol className="mt-2 space-y-3">
        {STEPS.map((step, index) => {
          const current = index === activeIndex
          const completed = index < activeIndex || released

          return (
            <li
              key={step.id}
              aria-current={current ? "step" : undefined}
              className={cn(
                "flex items-center gap-2.5 text-sm",
                current ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
                {completed ? (
                  <Check className={cn("size-3.5", current && "text-emerald-500")} />
                ) : (
                  <span className={cn("size-2 rounded-full", current ? "bg-primary" : "border border-muted-foreground")} />
                )}
              </span>
              {step.label}
            </li>
          )
        })}
      </ol>
    </details>
  )
}
