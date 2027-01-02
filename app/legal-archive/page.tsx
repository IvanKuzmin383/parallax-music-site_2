import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight, ChevronRight } from "lucide-react"
import {
  LEGAL_ARCHIVE_PATH, LEGAL_DOCUMENTS, legalEditions, legalEditionDate, readLegalEdition,
} from "@/lib/legal-archive"

export const metadata: Metadata = {
  title: "Архив документов",
  description: "Действующие и предыдущие редакции оферт, условий и политик Parallax Music.",
  alternates: { canonical: LEGAL_ARCHIVE_PATH },
}

export default function LegalArchivePage() {
  return (
    <main id="main-content" data-page-width data-page-start="nav" className="min-h-screen pb-20">
      <Link href="/" className="mb-(--page-nav-gap) inline-flex min-h-(--page-nav-height) items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-primary">
        <span aria-hidden="true">←</span> На главную
      </Link>
      <h1>Архив документов</h1>
      <p className="mt-4 max-w-2xl text-(--home-muted)">
        Название документа ведёт к действующему тексту. У каждой версии есть постоянная ссылка,
        даже если даты в документах совпадают.
      </p>
      <div className="mt-8 max-w-5xl divide-y divide-(--home-line) border-y border-(--home-line)">
        {LEGAL_DOCUMENTS.map(doc => (
          <section
            key={doc.key} id={doc.key}
            className="grid items-center gap-3 py-5 transition-colors target:bg-white/5 md:grid-cols-[1fr_1.45fr] md:gap-7"
          >
            <h2 className="text-lg font-semibold leading-snug">
              <Link href={doc.path} className="transition-colors hover:text-primary">
                {doc.title} <ArrowUpRight aria-hidden="true" className="inline size-4 text-primary" />
              </Link>
            </h2>
            <ul className="grid grid-cols-2 gap-2">
              {legalEditions(doc).map(edition => {
                const date = legalEditionDate(readLegalEdition(edition))
                const status = edition.current ? "Действующая" : "Архивная"
                return (
                  <li key={edition.id}>
                    <Link
                      href={edition.href}
                      prefetch={false}
                      aria-label={`${doc.title}. ${status} версия ${edition.number}${date ? " от " + date : ""}`}
                      className="group flex h-full items-center justify-between gap-1 rounded-xl border border-(--home-line) bg-(--home-surface) px-3 py-3 hover:border-(--home-accent) motion-safe:transition motion-safe:hover:-translate-y-0.5 md:px-4"
                    >
                      <span className="grid gap-1">
                        <span className={edition.current ? "text-sm font-semibold" : "text-sm text-(--home-muted)"}>{status}</span>
                        <span className="text-xs leading-relaxed text-(--home-muted)">
                          Версия {edition.number}{date && <span className="block">{date}</span>}
                        </span>
                      </span>
                      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-(--home-muted) group-hover:text-primary" />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </main>
  )
}
