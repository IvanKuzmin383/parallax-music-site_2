export type PhotoFormat = {
  id: string
  site: string
  label: string
  width: number
  height: number
  guide?: "circle" | "tv" | "promo"
}

export const formats: PhotoFormat[] = [
  { id: "vk-web", site: "VK Музыка", label: "Шапка сайта", width: 1820, height: 458 },
  { id: "yandex", site: "Яндекс Музыка", label: "Карточка", width: 1000, height: 1345 },
  { id: "spotify", site: "Spotify", label: "Аватар", width: 750, height: 750, guide: "circle" },
  { id: "story", site: "Анонс", label: "История", width: 1080, height: 1920, guide: "promo" },
  { id: "vk-app", site: "VK Музыка", label: "Приложение", width: 1500, height: 1120 },
  { id: "wave", site: "Яндекс Музыка", label: "Моя волна", width: 1000, height: 1345 },
  { id: "spotify-header", site: "Spotify", label: "Шапка", width: 2660, height: 1140 },
  { id: "apple", site: "Apple Music", label: "Профиль", width: 2400, height: 2400, guide: "circle" },
  { id: "zvuk", site: "Звук", label: "Аватар", width: 1080, height: 1080, guide: "circle" },
  { id: "youtube", site: "YouTube", label: "Баннер", width: 2560, height: 1440, guide: "tv" },
  { id: "channel", site: "YouTube", label: "Канал", width: 800, height: 800, guide: "circle" },
  { id: "post", site: "Анонс", label: "Пост", width: 1080, height: 1080, guide: "promo" },
]

export type Point = { x: number; y: number }
export type Crop = Point & { zoom: number; mode: "fill" | "blur" | "black" }
export type Promo = { artist: string; title: string; date: string; cover?: HTMLImageElement; light: boolean }

export function initialCrop(f: PhotoFormat, focus: Point): Crop {
  return { ...focus, zoom: f.id === "wave" ? 1.22 : 1, mode: "fill" }
}
export const clamp = (n: number) => Math.min(1, Math.max(0, n))

export function frame(f: PhotoFormat, w: number, h: number, c: Crop) {
  const scale = (c.mode === "fill" ? Math.max : Math.min)(f.width / w, f.height / h) * c.zoom
  const dx = w * scale, dy = h * scale
  const axis = (length: number, drawn: number, focus: number, anchor: number) =>
    drawn <= length ? (length - drawn) / 2 : Math.max(length - drawn, Math.min(0, length * anchor - focus * drawn))
  const x = axis(f.width, dx, c.x, .5)
  const y = axis(f.height, dy, c.y, f.height > f.width || f.guide === "promo" ? .36 : .5)
  // Apple requests a natural-size crop and at least 800 px per side.
  const width = f.id === "apple" ? Math.min(f.width, Math.floor(f.width / scale + 1e-6)) : f.width
  return { x, y, dx, dy, width, height: f.id === "apple" ? width : f.height, scale, blocked: f.id === "apple" && width < 800 }
}

function caption(ctx: CanvasRenderingContext2D, h: number, p: Promo) {
  if (!p.artist && !p.title && !p.date && !p.cover) return
  const gradient = ctx.createLinearGradient(0, h - 600, 0, h)
  gradient.addColorStop(0, "transparent")
  gradient.addColorStop(1, p.light ? "#ffe8d9" : "#090911")
  ctx.fillStyle = gradient
  ctx.fillRect(0, h - 600, 1080, 600)
  const left = p.cover ? 340 : 74
  if (p.cover) {
    const { naturalWidth: w, naturalHeight: height } = p.cover
    const s = Math.min(w, height)
    ctx.drawImage(p.cover, (w-s)/2, (height-s)/2, s, s, 72, h-344, 230, 230)
  }
  ctx.fillStyle = p.light ? "#171321" : "#fff"
  let y = h - 126
  for (const [value, size] of [[p.date.split("-").reverse().join("."), 36], [p.title, 72], [p.artist, 44]] as const) {
    if (!value) continue
    ctx.font = "bold " + size + "px Arial, sans-serif"
    ctx.fillText(value, left, y, 1010 - left)
    y -= size + 27
  }
}

export function paint(canvas: HTMLCanvasElement, img: HTMLImageElement, f: PhotoFormat, crop: Crop, promo: Promo, max = Infinity) {
  const r = frame(f, img.naturalWidth, img.naturalHeight, crop)
  const ratio = Math.min(1, max / Math.max(r.width, r.height))
  canvas.width = Math.max(1, Math.round(r.width * ratio))
  canvas.height = Math.max(1, Math.round(r.height * ratio))
  const ctx = canvas.getContext("2d", { alpha: false })
  if (!ctx) throw new Error("Не удалось открыть холст. Попробуйте фото меньшего размера.")
  ctx.scale(canvas.width / f.width, canvas.height / f.height)
  ctx.imageSmoothingQuality = "high"
  ctx.fillStyle = "#101019"
  ctx.fillRect(0, 0, f.width, f.height)
  if (crop.mode === "blur") {
    const b = frame(f, img.naturalWidth, img.naturalHeight, { ...crop, mode: "fill", zoom: 1 })
    ctx.save()
    ctx.filter = "blur(" + Math.max(3, canvas.width / 60) + "px)"
    ctx.globalAlpha = .65
    ctx.drawImage(img, b.x, b.y, b.dx, b.dy)
    ctx.restore()
  }
  ctx.drawImage(img, r.x, r.y, r.dx, r.dy)
  if (f.guide === "promo") caption(ctx, f.height, promo)
  return r
}

export async function encodePhoto(img: HTMLImageElement, f: PhotoFormat, crop: Crop, promo: Promo) {
  const canvas = document.createElement("canvas")
  try {
    const r = paint(canvas, img, f, crop, promo)
    if (r.blocked) throw new Error("Для Apple Music нужен кадр от 800 × 800 пикселей.")
    for (const quality of [.95, .89, .82, .74]) {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality))
      if (blob?.type === "image/jpeg" && blob.size <= 5_000_000) {
        return { name: f.id + "-" + r.width + "x" + r.height + ".jpg", blob }
      }
    }
    throw new Error("Не удалось сохранить JPG для " + f.site + ". Попробуйте другой снимок.")
  } finally { canvas.width = canvas.height = 1 }
}
