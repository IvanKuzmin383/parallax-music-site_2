"use client"

import ReactMarkdown from "react-markdown"
import type { ReactNode } from "react"
import remarkGfm from "remark-gfm"
import { articleLink } from "@/lib/article-link"
import { ARTIST_ACCOUNTS } from "@/lib/artist-access"
import { articleSections, outlineArticle } from "@/lib/article-outline"
import { insertReleaseAction, type ReleaseGuide } from "@/lib/article-release-cost"
import { trackGoal } from "@/lib/analytics"
import { freeTools } from "@/lib/marketing/public-tools"
import { ReleaseAction } from "./release-action"
import { ArticleNavigation } from "./article-navigation"
import styles from "./article.module.css"

interface ArticleContentProps {
  content: string
  guide?: ReleaseGuide
  artistGuide?: boolean
  before?: ReactNode
  children?: ReactNode
}

export function ArticleContent({ content, guide, artistGuide, before, children: after }: ArticleContentProps) {
  return (
    <ReactMarkdown
      rehypePlugins={guide
        ? [[insertReleaseAction, guide], [outlineArticle, { artistGuide }]]
        : [[outlineArticle, { artistGuide }]]}
      components={{
        article: ({ node, children }) => {
          const sections = articleSections(node)
          const showIndex = sections.length > 1
          return (
            <div className={showIndex ? styles.layout : styles.single}>
              {showIndex && <ArticleNavigation sections={sections} />}
              <div className={styles.reading}>
                {before}
                <div className={`prose prose-lg dark:prose-invert max-w-none ${styles.content}`}>
                  {children}
                </div>
                {after}
              </div>
            </div>
          )
        },
        aside: ({ node }) => guide ? (
          <ReleaseAction guide={guide} showPricing={node?.properties["data-pricing"] === "add"} />
        ) : null,
        h1: ({ children }) => <h2>{children}</h2>,
        h2: ({ children, id }) => {
          const platform = artistGuide && ARTIST_ACCOUNTS.some(item => item.anchor === id)
          if (!platform) return <h2 id={id} tabIndex={id ? -1 : undefined}>{children}</h2>
          return (
            <h2 id={id} tabIndex={-1} className="flex items-start justify-between gap-3">
              <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
              <a href="#artist-guide" aria-label="К списку площадок" title="К списку площадок"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-base hover:bg-foreground/5">↑</a>
            </h2>
          )
        },
        pre: ({ children }) => <pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-words">{children}</pre>,
        a: ({ href, title, children }) => {
          const url = href && articleLink(href)
          const tool = freeTools.find(({ slug }) => url?.split(/[?#]/)[0] === "/tools/" + slug)
          return (
            <a className="font-medium underline underline-offset-4 decoration-primary/60" href={url} title={title}
              onClick={tool ? () => trackGoal("cta_features_click", { location: "blog", tool: tool.slug }) : undefined}>
              {children}
            </a>
          )
        },
        table: ({ children }) => (
          <div className="my-4 max-w-full overflow-x-auto rounded-lg text-sm" role="region" aria-label="Таблица" tabIndex={0}>
            <table className="text-left [overflow-wrap:normal] [&_th]:min-w-32">{children}</table>
          </div>
        ),
      }}
      remarkPlugins={[remarkGfm]}
    >
      {content}
    </ReactMarkdown>
  )
}
