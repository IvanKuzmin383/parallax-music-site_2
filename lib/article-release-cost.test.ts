import test from "node:test"
import assert from "node:assert/strict"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { getReleaseGuide, insertReleaseAction, releaseCostHref } from "./article-release-cost"

function html(content: string) {
  const guide = getReleaseGuide("kak-zagruzit-pesnyu-v-vk")
  assert.ok(guide)
  return renderToStaticMarkup(createElement(ReactMarkdown, {
    children: content,
    remarkPlugins: [remarkGfm],
    rehypePlugins: [[insertReleaseAction, guide]],
  }))
}

test("расчёт размещается один раз после инструкции, до следующего раздела", () => {
  const result = html("1. Подготовьте релиз\n\n## У меня уже есть аудиозапись с таким названием\n\n## Читайте также")
  assert.match(result, /<\/ol>\s*<aside data-pricing="add"><\/aside>\s*<h2>У меня/)
  assert.equal(result.match(/<aside/g)?.length, 1)
  assert.equal(releaseCostHref, "/distribution#release-cost")
})

test("при правке статьи сохраняются ссылки CMS и сначала идут действия, затем другие материалы", () => {
  const result = html("См. [тарифы][price]\n\n## Читайте **также**\n\n[price]: /pricing?billing=onetime#pricing")
  assert.match(result, /href="\/pricing\?billing=onetime#pricing"/)
  assert.match(result, /<aside data-pricing="existing"><\/aside>\s*<h2>Читайте/)
  assert.match(html("Только текст"), /<\/p><aside data-pricing="add"><\/aside>$/)
})

test("ссылка на калькулятор исключает повтор, код и адрес другого сайта не исключают", () => {
  for (const prefix of ["", "https://parallaxmusic.ru", "https://radioy.ru"]) {
    assert.doesNotMatch(html(`[Смета](${prefix}${releaseCostHref})`), /<aside/)
  }
  assert.match(html("`/distribution#release-cost` и [ссылка](https://other.invalid/pricing)"), /data-pricing="add"/)
})

test("кнопку не получают статьи без намерения выпустить релиз и гайд с готовым калькулятором", () => {
  for (const slug of ["kak-pridumat-pripev", "kak-obrezat-pesnyu-dlya-ringtona", "kak-vylozhit-pesnyu-v-yandeks-muzyku", "unknown"]) {
    assert.equal(getReleaseGuide(slug), undefined)
  }
  assert.ok(getReleaseGuide("singl-ep-ili-albom"))
})
