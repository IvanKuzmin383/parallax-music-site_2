import { stat } from "node:fs/promises"
import path from "node:path"
import sharp from "sharp"
import {
  buildCoverDerivativeCachePath,
  readCoverDerivativeCache,
  writeCoverDerivativeCacheAtomically,
} from "@/lib/cover-derivative-cache"
import {
  cabinetCoverSharpSemaphore,
  ensureCabinetCoverSharpConfigured,
} from "@/lib/cover-sharp-config"
import { getPublicSmartlink } from "@/lib/smartlink"
import { isSmartlinkStage } from "@/lib/smartlink-public-origin"

ensureCabinetCoverSharpConfigured()

/** Квадрат для OG / Telegram (лимит ~5 MB на превью). */
export const SMARTLINK_OG_WIDTH = 1200
export const SMARTLINK_OG_QUALITY = 82

async function renderOgJpeg(coverPath: string, width: number, quality: number): Promise<Buffer> {
  return sharp(coverPath, { sequentialRead: true })
    .rotate()
    .resize({ width, height: width, fit: "cover", position: "centre" })
    .jpeg({ quality, mozjpeg: true })
    .toBuffer()
}

let stageArtwork: Promise<Buffer> | undefined

// На стейдже есть исторические адреса без копий исходных обложек.
// Никогда не записывать подстановку в кэш релиза или в базу.
function stageAlbumArtwork(): Promise<Buffer> {
  return stageArtwork ??= sharp(path.join(process.cwd(), "public", "brand", "parallax-favicon.png"))
    .resize(480, 480)
    .extend({ top: 360, bottom: 360, left: 360, right: 360, background: "#151518" })
    .flatten({ background: "#151518" })
    .jpeg({ quality: SMARTLINK_OG_QUALITY })
    .toBuffer()
    .catch(error => {
      stageArtwork = undefined
      throw error
    })
}

/**
 * JPEG 1200×1200 для смартлинка (кэш рядом с обложками). null - трек не найден или нет файла.
 */
export async function renderSmartlinkOgCover(slug: string): Promise<{ buffer: Buffer; placeholder: boolean } | null> {
  const pub = await getPublicSmartlink(slug)
  if (!pub?.coverPath) return null

  try {
    const srcStat = await stat(pub.coverPath)
    const coversDir = path.dirname(pub.coverPath)
    const cachePath = buildCoverDerivativeCachePath({
      coversDir,
      trackId: `smartlink-og-${pub.cacheKey}`,
      width: SMARTLINK_OG_WIDTH,
      quality: SMARTLINK_OG_QUALITY,
      format: "jpeg",
      sourceMtimeMs: srcStat.mtimeMs,
    })

    let buffer = await readCoverDerivativeCache(cachePath)
    if (!buffer) {
      buffer = await cabinetCoverSharpSemaphore.runExclusive(() =>
        renderOgJpeg(pub.coverPath, SMARTLINK_OG_WIDTH, SMARTLINK_OG_QUALITY)
      )
      await writeCoverDerivativeCacheAtomically(cachePath, buffer)
    }
    return { buffer, placeholder: false }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      if (pub.source === "album" && isSmartlinkStage()) {
        return { buffer: await stageAlbumArtwork(), placeholder: true }
      }
      return null
    }
    console.error("[smartlink] renderSmartlinkOgCover error:", error)
    return null
  }
}

export const SMARTLINK_COVER_CACHE_CONTROL =
  "public, max-age=86400, stale-while-revalidate=604800"
