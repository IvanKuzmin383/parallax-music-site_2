import { imageSize } from "image-size"
import { readFilePrefix } from "@/lib/node-streaming-multipart"

export const MAX_CABINET_COVER_BYTES = 20 * 1024 * 1024

const PREFIX_STEPS = [64 * 1024, 256 * 1024, 1024 * 1024, 4 * 1024 * 1024, 12 * 1024 * 1024] as const

function tryParseDimensions(buffer: Buffer): { width: number; height: number } | null {
  // Не передаём другие форматы парсеру, даже если у файла расширение .jpg или .png.
  const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  const png = buffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
  if (!jpeg && !png) return null
  try {
    const d = imageSize(buffer)
    if (d.width && d.height) return { width: d.width, height: d.height }
  } catch {
    // неполный или битый префикс
  }
  return null
}

/**
 * Те же правила, что при POST /api/cabinet/tracks: JPEG/PNG, до 20 MB, 3000×3000.
 * @param extLower расширение без точки, в нижнем регистре (из имени файла или пути)
 * @returns текст ошибки или null, если файл допустим
 */
export function validateCabinetCoverImage(
  buffer: Buffer,
  extLower: string | undefined
): string | null {
  if (!extLower || !["jpg", "jpeg", "png"].includes(extLower)) {
    return "Обложка должна быть в формате JPEG или PNG"
  }
  if (buffer.length > MAX_CABINET_COVER_BYTES) {
    return "Размер обложки не должен превышать 20 MB"
  }
  const dimensions = tryParseDimensions(buffer)
  if (!dimensions) {
    return "Не удалось определить размеры обложки. Загрузите корректный JPEG/PNG файл."
  }
  if (dimensions.width !== 3000 || dimensions.height !== 3000) {
    return "Обложка должна быть строго 3000×3000 пикселей"
  }
  return null
}

/**
 * Проверка обложки по пути к файлу без чтения всего файла в память (ступенчато, по префиксу).
 *
 * JPEG: `image-size` на обрезанном префиксе иногда отдаёт ложные размеры
 * (SOF далеко в файле) - не останавливаемся на первом разборе, пока префикс
 * не совпадёт с полным файлом или размеры не стабилизируются на большем куске.
 */
export async function validateCabinetCoverImageFromFilePath(
  filePath: string,
  extLower: string | undefined,
  fileSizeBytes: number
): Promise<string | null> {
  if (!extLower || !["jpg", "jpeg", "png"].includes(extLower)) {
    return "Обложка должна быть в формате JPEG или PNG"
  }
  if (fileSizeBytes > MAX_CABINET_COVER_BYTES) {
    return "Размер обложки не должен превышать 20 MB"
  }
  if (fileSizeBytes <= 0) {
    return "Не удалось определить размеры обложки. Загрузите корректный JPEG/PNG файл."
  }

  const isJpeg = extLower === "jpg" || extLower === "jpeg"
  let lastReadCap = 0
  let dimensions: { width: number; height: number } | null = null
  let dimensionsReliable = false

  for (const step of PREFIX_STEPS) {
    const cap = Math.min(step, fileSizeBytes)
    if (cap <= lastReadCap) continue
    const prefix = await readFilePrefix(filePath, cap)
    lastReadCap = prefix.length
    const parsed = tryParseDimensions(prefix)
    if (!parsed) {
      if (cap >= fileSizeBytes) break
      continue
    }
    const sameAsBefore =
      !!dimensions &&
      dimensions.width === parsed.width &&
      dimensions.height === parsed.height
    dimensions = parsed
    // PNG: IHDR в начале. JPEG: ложные размеры с короткого префикса - ждём
    // совпадения на большем куске или полного файла.
    if (!isJpeg || sameAsBefore || cap >= fileSizeBytes) {
      dimensionsReliable = true
      break
    }
  }

  if (!dimensionsReliable && lastReadCap < fileSizeBytes) {
    const full = await readFilePrefix(filePath, fileSizeBytes)
    const parsed = tryParseDimensions(full)
    if (parsed) dimensions = parsed
  }

  if (!dimensions) {
    return "Не удалось определить размеры обложки. Загрузите корректный JPEG/PNG файл."
  }
  if (dimensions.width !== 3000 || dimensions.height !== 3000) {
    return "Обложка должна быть строго 3000×3000 пикселей"
  }
  return null
}
