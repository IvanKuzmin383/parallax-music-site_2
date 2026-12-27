// Снимок публичных адресов на 27.12.2026. Только GET, без токенов, CMS и БД.
// node scripts/check-legacy-seo.mjs http://127.0.0.1:3419 https://parallaxmusic.ru
import { readFile } from "node:fs/promises"

const [server, expected = server] = process.argv.slice(2)
if (!server) throw new Error("Укажите URL проверяемого сервера и при необходимости публичный домен.")
const origin = new URL(server).origin
const canonical = new URL(expected).origin
const assets = new URL("../assets/blog-covers/", import.meta.url)
const covers = JSON.parse(await readFile(new URL("index.json", assets), "utf8"))
const pages = [
  "/", "/stihi", "/promotion", "/promotion/first-listeners", "/promotion/yandex-playlists",
  "/promotion/vk-ads", "/promotion/yandex-direct", "/promotion/tiktok-shorts",
  "/blog", "/cases", "/terms", "/offer", "/offer/playlist", "/personal-data-consent",
  "/cases/where-mountains-dream",
  ...Object.keys(covers).map(slug => "/blog/" + slug),
  "/blog/zakon-o-zaschite-russkogo-yazyka", "/blog/kak_popast_v_plejlisty",
  "/blog/kak-perenesti-reliz-k-drugomu-distribyutoru-i-sohranit-statistiku",
]
const images = [
  "/blog/article_law.png", "/blog/placeholder.jpg", "/blog/track_transfer.png",
  "/hero-studio.webp", "/music-studio-recording-session-dark-moody-atmosphe.jpg",
  "/cases/where-mountains-dream/vk-music-sources.webp",
  "/cases/where-mountains-dream/bandlink-services.webp",
  ...Object.values(covers).flatMap(({ card, hero }) => [card, hero]).map(name => "/api/blog-covers/" + name),
]

async function fetchUrl(path) {
  return fetch(origin + path, { redirect: "manual", signal: AbortSignal.timeout(150000) })
}
async function load(path) {
  const response = await fetchUrl(path)
  if (response.status !== 200) throw new Error("HTTP " + response.status)
  return response
}

let failed = 0
async function check(path, callback) {
  try {
    await callback()
    console.log("OK", path)
  } catch (error) {
    console.error("ERROR", path, error.message)
    failed++
  }
}

const address = path => new URL(path, canonical).href
await check("/sitemap.xml", async () => {
  const xml = await (await load("/sitemap.xml")).text()
  const urls = new Set([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, location]) => new URL(location).href))
  const missing = pages.filter(path => !urls.has(address(path)))
  if (missing.length) throw new Error("Отсутствуют " + missing.join(", "))
})

for (const path of pages) {
  await check(path, async () => {
    const html = await (await load(path)).text()
    const canon = (html.match(/<link\b[^>]*>/gi) ?? []).filter(tag => /\brel=["']canonical["']/i.test(tag))
    const href = canon[0]?.match(/\bhref=["']([^"']+)["']/i)?.[1]
    if (canon.length !== 1 || !href || new URL(href).href !== address(path)) {
      throw new Error("Проверить canonical " + (href ?? "-"))
    }
    const headings = html.match(/<h1(?:\s|>)/gi) ?? []
    if (headings.length !== 1) throw new Error("Количество H1 " + headings.length)
    if (path.startsWith("/blog/")) {
      const slug = path.slice("/blog/".length)
      const image = (html.match(/<meta\b[^>]*>/gi) ?? []).find(tag => /\bproperty=["']og:image["']/i.test(tag))
      const src = image?.match(/\bcontent=["']([^"']+)["']/i)?.[1]
      if (!src) throw new Error("Отсутствует og:image")
      if (covers[slug] && new URL(src).href !== address("/api/blog-covers/" + covers[slug].hero)) {
        console.warn("Сверить заменённое изображение с CMS", path)
      }
    }
  })
}

await check("/terms-of-use", async () => {
  const r = await fetchUrl("/terms-of-use")
  if (![301, 308].includes(r.status) || new URL(r.headers.get("location"), origin).href !== origin + "/terms") {
    throw new Error("Ожидался постоянный редирект на /terms, HTTP " + r.status)
  }
})

for (const path of images) {
  await check(path, async () => {
    const response = await load(path)
    const type = response.headers.get("content-type") ?? ""
    const bytes = Buffer.from(await response.arrayBuffer())
    if (!type.startsWith("image/") || !bytes.length) throw new Error("Пустой файл или неверный тип " + type)
    if (path.startsWith("/api/blog-covers/")) {
      const original = await readFile(new URL(path.split("/").pop(), assets))
      if (!original.equals(bytes)) throw new Error("Отличается от архива, сверить с CMS перед переносом")
      if (!type.startsWith("image/png")) throw new Error("Ожидается PNG, получено " + type)
    }
  })
}

console.log("Страниц", pages.length, "изображений", images.length, "карт сайта 1, редиректов 1, ошибок", failed)
if (failed) process.exitCode = 1
