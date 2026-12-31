import type { AllowElement } from "react-markdown"
import { ARTIST_ACCOUNTS } from "./artist-access"

type Root = Extract<NonNullable<Parameters<AllowElement>[2]>, { type: "root" }>
type Node = Root["children"][number]
type Element = Extract<Node, { type: "element" }>

export type ArticleSection = { id: string; title: string }

function label(node: Node): string {
  if (node.type === "text") return node.value
  if (node.type !== "element") return ""
  if (node.tagName === "br") return " "
  if (node.tagName === "img") return String(node.properties.alt ?? "")
  if (node.properties.dataFootnoteRef) return ""
  return node.children.map(label).join("")
}

// Use the same parsed headings for the page and the index. Code samples,
// blockquotes, inline formatting and injected actions need no second parser.
export function outlineArticle({ artistGuide }: { artistGuide?: boolean }) {
  return (tree: Root) => {
    const used = new Set<string>()
    const sections: ArticleSection[] = []
    for (const node of tree.children) {
      if (node.type !== "element" || (node.tagName !== "h2" && node.tagName !== "h1")) continue
      node.tagName = "h2"
      const title = label(node).replace(/\s+/g, " ").trim()
      if (!title) continue
      const platform = artistGuide && ARTIST_ACCOUNTS.find(item => title.startsWith(item.name))
      const slug = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")
      const base = platform ? platform.anchor : "section-" + (slug || sections.length + 1)
      let id = base
      for (let suffix = 2; used.has(id); suffix++) id = base + "-" + suffix
      used.add(id)
      node.properties.id = id
      sections.push({ id, title })
    }

    // The article renderer replaces this wrapper with the responsive layout.
    const wrapper: Element & { sections: ArticleSection[] } = {
      type: "element", tagName: "article", properties: {}, sections,
      children: tree.children.filter(child => child.type !== "doctype"),
    }
    tree.children.splice(0, tree.children.length, wrapper)
  }
}

export function articleSections(node?: Element): ArticleSection[] {
  return node && "sections" in node && Array.isArray(node.sections) ? node.sections : []
}
