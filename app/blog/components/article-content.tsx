"use client"

import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { articleLink } from "@/lib/article-link"
import { trackGoal } from "@/lib/analytics"
import { freeTools } from "@/lib/marketing/public-tools"

interface ArticleContentProps {
  content: string
}

export function ArticleContent({ content }: ArticleContentProps) {
  return (
    <div>
      <ReactMarkdown
        components={{
          h1: ({ children }) => <h2>{children}</h2>,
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
              <table className="text-left">{children}</table>
            </div>
          ),
        }}
        remarkPlugins={[remarkGfm]}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
