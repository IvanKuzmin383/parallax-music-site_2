// В старых статьях из CMS сохранились абсолютные адреса и переходы через Дзен.
// Переписываем только известные маршруты сайта, не меняя сохранённый Markdown.
export function articleLink(href: string) {
  if (!href.startsWith("https://")) return href
  try {
    const url = new URL(href)
    if (url.origin === "https://dzen.ru" && url.pathname === "/away") {
      const target = url.searchParams.get("to")
      if (target === "https://parallaxmusic.ru" || target === "https://parallaxmusic.ru/") return "/"
      if (target === "https://playlisthub.ru" || target === "https://playlisthub.ru/") return "https://playlisthub.ru/"
    }
    if (url.origin === "https://parallaxmusic.ru" && /^\/(?:blog(?:\/[\w-]+)?\/?)?$/.test(url.pathname)) {
      return url.pathname + url.search + url.hash
    }
  } catch {
    // Сохраняем исходную ссылку, уже проверенную ReactMarkdown.
  }
  return href
}
