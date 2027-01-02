import Link from "next/link"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { CopyProtected } from "@/components/copy-protected"
import {
  LEGAL_ARCHIVE_PATH, currentLegalEdition, readLegalEdition,
  type LegalDocumentKey, type LegalEdition,
} from "@/lib/legal-archive"
import styles from "@/components/marketing/public-site.module.css"

type LegalDocumentPageProps = { documentKey: LegalDocumentKey } | { edition: LegalEdition }

export function LegalDocumentPage(props: LegalDocumentPageProps) {
  const permanent = "edition" in props
  const edition = permanent ? props.edition : currentLegalEdition(props.documentKey)
  const { doc } = edition
  const content = readLegalEdition(edition)
  const archiveHref = `${LEGAL_ARCHIVE_PATH}#${doc.key}`
  return (
    <main id="main-content" data-page-width data-page-start="nav" className="min-h-screen">
      <article className={`pb-20 ${styles.legalDocument}`}>
        <div className="mx-auto max-w-[860px]">
          <div className="mb-(--page-nav-gap) flex min-h-(--page-nav-height) flex-wrap items-center justify-between gap-x-3">
            <Link
              href={permanent ? archiveHref : "/"}
              className="inline-flex min-h-(--page-nav-height) items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-primary"
            >
              <span aria-hidden="true">←</span>
              <span>{permanent ? "Архив документов" : "На главную"}</span>
            </Link>
            {!permanent && (
              <Link href={archiveHref} className="py-2 text-sm text-muted-foreground transition-colors hover:text-primary">
                Архив документов
              </Link>
            )}
          </div>

          {permanent && (
            <aside className="mb-7 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/15 bg-white/5 p-4 text-sm">
              <strong>{edition.current ? "Действующая редакция" : "Архивная редакция"} · Версия {edition.number}</strong>
              <Link href={doc.path} className="underline underline-offset-4 transition-colors hover:text-primary">
                {edition.current ? "Основная страница документа" : "Открыть действующую редакцию"}
              </Link>
            </aside>
          )}
          <CopyProtected className="prose prose-lg dark:prose-invert max-w-none [&_ul]:list-disc [&_ol]:list-decimal [&_li]:my-1">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{content.replace(/^## /, "# ")}</ReactMarkdown>
          </CopyProtected>
        </div>
      </article>
    </main>
  )
}
