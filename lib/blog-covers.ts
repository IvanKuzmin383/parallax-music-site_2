import { promises as fs } from "fs"
import path from "path"
import sharp from "sharp"
import { getUploadsBasePath } from "@/lib/tracks"
import legacyCovers from "@/assets/blog-covers/index.json"

export const BLOG_COVER_PUBLIC_PREFIX = "/api/blog-covers"
export const MAX_BLOG_COVER_BYTES = 10 * 1024 * 1024

const SAFE_NAME_RE = /^[a-zA-Z0-9._-]+\.(jpe?g|png)$/i
const archivedNames = new Set(Object.values(legacyCovers).flatMap(({ card, hero }) => [card, hero]))

export function isBlogCoverPublicPath(value: string | null | undefined): boolean {
  if (!value) return false
  return value.startsWith(`${BLOG_COVER_PUBLIC_PREFIX}/`) && value.length > BLOG_COVER_PUBLIC_PREFIX.length + 1
}

/** Допустимое значение ogImage: URL, /blog/..., /api/blog-covers/... */
export function isValidArticleOgImage(value: string | null | undefined): boolean {
  if (!value) return true
  const v = value.trim()
  if (!v) return true
  if (v.startsWith("http://") || v.startsWith("https://")) return true
  if (v.startsWith("/blog/") && v.length > 6) return true
  if (isBlogCoverPublicPath(v)) {
    const name = path.basename(v)
    return SAFE_NAME_RE.test(name)
  }
  return false
}

export function blogCoverPublicPath(fileName: string): string {
  return `${BLOG_COVER_PUBLIC_PREFIX}/${fileName}`
}

export function parseBlogCoverFileName(publicPath: string): string | null {
  if (!isBlogCoverPublicPath(publicPath)) return null
  const name = path.basename(publicPath)
  if (!SAFE_NAME_RE.test(name)) return null
  return name
}

export async function getBlogCoversDir(): Promise<string> {
  const base = await getUploadsBasePath()
  const dir = path.join(base, "blog-covers")
  await fs.mkdir(dir, { recursive: true })
  return dir
}

// В старых загрузках встречаются PNG с расширением .jpg. Сохраняем исходный URL.
export async function readBlogCoverInfo(file: string) {
  const { format, width, height } = await sharp(file).metadata()
  if (!width || !height || !["jpeg", "png", "webp"].includes(format)) return null
  return { width, height, contentType: `image/${format}` }
}

export function resolveBlogCoverAbsolutePath(fileName: string, coversDir: string): string | null {
  if (!SAFE_NAME_RE.test(fileName)) return null
  const resolvedDir = path.resolve(coversDir)
  const resolved = path.resolve(coversDir, fileName)
  const rel = path.relative(resolvedDir, resolved)
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null
  return resolved
}

// CMS имеет приоритет. Архив сохраняет исходные адреса при переносе на пустой диск.
// Не подменяем ошибки доступа, повреждённые или заменённые редактором файлы.
export async function locateBlogCover(fileName: string, coversDir?: string) {
  const dir = coversDir ?? path.join(await getUploadsBasePath(), "blog-covers")
  const file = resolveBlogCoverAbsolutePath(fileName, dir)
  if (!file) return null
  const inspect = async (location: string, archived: boolean) => {
    const info = await fs.stat(location)
    if (!info.isFile()) return null
    const image = await readBlogCoverInfo(location).catch(() => null)
    return image && { file: location, size: info.size, archived, ...image }
  }
  try {
    return await inspect(file, false)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    if (!archivedNames.has(fileName)) return null
    return inspect(path.join(process.cwd(), "assets", "blog-covers", fileName), true)
  }
}
