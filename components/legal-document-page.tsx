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
    <main className="min-h-screen bg-background pt-20">
      <article className={`container mx-auto px-4 py-12 ${styles.legalDocument}`}>
        <div className="max-w-4xl mx-auto">
          <div className="mb-6">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm text-rose-400 hover:text-rose-300 transition-colors"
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
