import Link from "next/link"
import { cn } from "@/lib/utils"
import type { CaseStudyMeta } from "@/data/cases"

export type CaseMetric = {
  label: string
  value: string
  hint?: string
}

interface CaseStudyLayoutProps {
  meta: Pick<CaseStudyMeta, "title" | "artistName" | "genre" | "coverImage" | "excerpt" | "services">
  metrics?: CaseMetric[]
  /** Шире контейнер для таблиц и графиков */
  wide?: boolean
  children: React.ReactNode
}

export function CaseStudyLayout({ meta, metrics, children, wide }: CaseStudyLayoutProps) {
  return (
    <main id="main-content" data-page-width data-page-start="nav" className="min-h-screen">
      <article className="pb-16">
        <div className={wide ? "max-w-6xl" : "max-w-[860px]"}>
          <div className="mb-(--page-nav-gap) flex min-h-(--page-nav-height) items-center">
            <Link
              href="/cases"
              className="inline-flex min-h-(--page-nav-height) items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-primary"
            >
              <span aria-hidden="true">←</span>
              <span>Назад к кейсам</span>
            </Link>
          </div>

          <header className="mb-10 space-y-4">
            <h1 className="text-balance">{meta.title}</h1>
            {!meta.title.includes(meta.artistName) && (
              <p className="text-sm font-medium">{meta.artistName}</p>
            )}
            {meta.excerpt && (
              <p className="max-w-3xl leading-relaxed text-muted-foreground">{meta.excerpt}</p>
            )}
            {(meta.genre || (meta.services?.length ?? 0) > 0) && (
              <div className="flex flex-wrap gap-2">
                {meta.genre && (
                  <span className="rounded bg-muted/50 px-3 py-1 text-sm text-muted-foreground">{meta.genre}</span>
                )}
                {meta.services?.map((service) => (
                  <span
                    key={service}
                    className="text-sm text-muted-foreground bg-muted/50 px-3 py-1 rounded"
                  >
                    {service}
                  </span>
                ))}
              </div>
            )}
          </header>

          {metrics && metrics.length > 0 && (
            <div
              className={cn(
                "grid gap-4 mb-12",
                metrics.length >= 4 ? "grid-cols-2 md:grid-cols-4" : "grid-cols-2 md:grid-cols-3",
              )}
            >
              {metrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-lg border border-border bg-card p-4 text-center"
                >
                  <p className="text-xl md:text-3xl font-bold text-primary">{m.value}</p>
                  <p className="text-sm font-medium mt-1">{m.label}</p>
                  {m.hint && <p className="text-xs text-muted-foreground mt-1">{m.hint}</p>}
                </div>
              ))}
            </div>
          )}

          <div className="space-y-10 text-muted-foreground">{children}</div>

          <div className="mt-16 pt-8 border-t border-border text-center">
            <p className="text-muted-foreground mb-4">Как спланировать продвижение своего релиза?</p>
            <Link
              href="/promotion"
              className="inline-flex items-center justify-center rounded-md bg-primary px-6 py-2 text-sm font-medium uppercase tracking-wider text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Выбрать продвижение
            </Link>
          </div>
        </div>
      </article>
    </main>
  )
}
