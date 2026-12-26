"use client"

import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { articleLink } from "@/lib/article-link"

interface ArticleContentProps {
  content: string
}

export function ArticleContent({ content }: ArticleContentProps) {
  return (
    <div>
      <ReactMarkdown
        components={{
          h1: ({ children }) => <h2>{children}</h2>,
          a: ({ href, title, children }) => <a href={href && articleLink(href)} title={title}>{children}</a>,
        }}
        remarkPlugins={[remarkGfm]}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
