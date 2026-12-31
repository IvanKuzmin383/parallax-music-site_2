import Link from "next/link"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { CopyProtected } from "@/components/copy-protected"
import styles from "@/components/marketing/public-site.module.css"

type LegalDocumentPageProps = {
  content: string
}

export function LegalDocumentPage({ content }: LegalDocumentPageProps) {
  return (
    <main id="main-content" data-page-width data-page-start="nav" className="min-h-screen">
      <article className={`pb-20 ${styles.legalDocument}`}>
        <div className="max-w-[860px]">
          <div className="mb-(--page-nav-gap) flex min-h-(--page-nav-height) items-center">
            <Link
              href="/"
              className="inline-flex min-h-(--page-nav-height) items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-primary"
            >
              <span aria-hidden="true">←</span>
              <span>На главную</span>
            </Link>
          </div>

          <CopyProtected className="prose prose-lg dark:prose-invert max-w-none [&_ul]:list-disc [&_ol]:list-decimal [&_li]:my-1">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{content.replace(/^## /, "# ")}</ReactMarkdown>
          </CopyProtected>
        </div>
      </article>
    </main>
  )
}
