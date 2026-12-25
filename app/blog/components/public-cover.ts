import { stat } from "node:fs/promises"
import path from "node:path"
import { cache } from "react"
import { getUploadsBasePath } from "@/lib/tracks"
import { isBlogCoverPublicPath, parseBlogCoverFileName, resolveBlogCoverAbsolutePath } from "@/lib/blog-covers"

// Не меняем URL в редакторе. Если файл восстановят, он снова появится и в статье, и в OG.
export const publicCover = cache(async (slug: string, preferred?: string, alternate?: string) => {
  for (const src of [preferred, alternate]) {
    if (!src) continue
    if (!isBlogCoverPublicPath(src)) return src
    const name = parseBlogCoverFileName(src)
    if (!name) continue
    const file = resolveBlogCoverAbsolutePath(name, path.join(await getUploadsBasePath(), "blog-covers"))
    if (file && await stat(file).then(info => info.isFile()).catch(() => false)) return src
  }
  const picture = /pleylist|plejlist|impuls/.test(slug) ? "03-promotion-concert"
    : /ai-muzyku/.test(slug) ? "04-tools-studio-console"
    : /isrc|statistiku/.test(slug) ? "05-stats-studio-monitors"
    : /vypustit|vylozhit/.test(slug) ? "02-distribution-vinyl-mic" : "01-hero-musician"
  return "/marketing/home-atmospheric/" + picture + ".webp"
})
