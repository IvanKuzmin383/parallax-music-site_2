import path from "node:path"
import { cache } from "react"
import { getUploadsBasePath } from "@/lib/tracks"
import { isBlogCoverPublicPath, parseBlogCoverFileName, readBlogCoverInfo, resolveBlogCoverAbsolutePath } from "@/lib/blog-covers"

// Кеш ограничен текущим рендером. Внешние адреса с сервера не запрашиваем.
const uploadedCoverInfo = cache(async (src: string) => {
  const name = parseBlogCoverFileName(src)
  if (!name) return null
  const file = resolveBlogCoverAbsolutePath(name, path.join(await getUploadsBasePath(), "blog-covers"))
  return file ? readBlogCoverInfo(file).catch(() => null) : null
})

export async function coverDimensions(src: string) {
  const info = isBlogCoverPublicPath(src)
    ? await uploadedCoverInfo(src)
    : /^\/(?:blog|marketing\/home-atmospheric)\/(?:[\w-]+\/)*[\w-]+\.(?:png|jpe?g|webp)$/i.test(src)
      ? await readBlogCoverInfo(path.join(process.cwd(), "public", src)).catch(() => null)
      : null
  return info ? { width: info.width, height: info.height } : undefined
}

// Не меняем URL в редакторе. Если файл восстановят, он снова появится и в статье, и в OG.
export const publicCover = cache(async (slug: string, preferred?: string, alternate?: string) => {
  for (const src of [preferred, alternate]) {
    if (!src) continue
    if (!isBlogCoverPublicPath(src)) return src
    if (await uploadedCoverInfo(src)) return src
  }
  const picture = /pleylist|plejlist|impuls/.test(slug) ? "03-promotion-concert"
    : /ai-muzyku/.test(slug) ? "04-tools-studio-console"
    : /isrc|statistiku/.test(slug) ? "05-stats-studio-monitors"
    : /vypustit|vylozhit/.test(slug) ? "02-distribution-vinyl-mic" : "01-hero-musician"
  return "/marketing/home-atmospheric/" + picture + ".webp"
})
