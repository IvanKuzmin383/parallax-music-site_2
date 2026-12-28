import assert from "node:assert/strict"
import test from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { ARTIST_ACCOUNTS } from "./artist-access"
import { articleSections, outlineArticle, type ArticleSection } from "./article-outline"
import { getReleaseGuide, insertReleaseAction } from "./article-release-cost"

function render(content: string, artistGuide = false) {
  const guide = getReleaseGuide("kak-zagruzit-pesnyu-v-vk")!
  let sections: ArticleSection[] = []
  const html = renderToStaticMarkup(createElement(ReactMarkdown, {
    children: content,
    remarkPlugins: [remarkGfm],
    rehypePlugins: [[insertReleaseAction, guide], [outlineArticle, { artistGuide }]],
    components: {
      article: ({ node, children }) => {
        sections = articleSections(node)
        return createElement("div", null, children)
      },
    },
  }))
  return { sections, html }
}

test("оглавление использует реальные разделы с разметкой, без цитат, кода и подзаголовков", () => {
  const { sections, html } = render([
    "# Начало", "## **Выбрать** [сервис](/tools) и `BPM`", "### Пример",
    "> ## Цитата", "~~~md\n## Пример кода\n~~~", "Итоги\n------",
  ].join("\n\n"))
  assert.deepEqual(sections.map(s => s.title), ["Начало", "Выбрать сервис и BPM", "Итоги"])
  for (const { id } of sections) assert.ok(html.includes('<h2 id="' + id + '">'))
  assert.ok(html.includes("<aside"))
  assert.ok(!html.includes("<h1"))
  assert.deepEqual(render("Короткий текст без разделов.").sections, [])
})

test("одинаковые заголовки получают разные якоря, остальные ссылки стабильны", () => {
  const { sections } = render("## Где?\n\n## Где!\n\n## Где-2\n\n## 🎧\n\n## Итоги")
  assert.equal(new Set(sections.map(s => s.id)).size, 5)
  assert.equal(sections.at(-1)?.id, render("## Итоги").sections[0].id)
})

test("переходы к инструкциям из кабинета сохраняют постоянные адреса", () => {
  const { sections, html } = render(ARTIST_ACCOUNTS.map(({ name }) => "## **" + name + "** для артиста").join("\n\n"), true)
  assert.deepEqual(sections.map(({ id }) => id), ARTIST_ACCOUNTS.map(({ anchor }) => anchor))
  for (const { anchor } of ARTIST_ACCOUNTS) assert.ok(html.includes('id="' + anchor + '"'))
})
