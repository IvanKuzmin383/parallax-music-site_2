import type { Scene } from "./types"

type Art = Scene["cover"]
const rounds = new WeakMap<Art, HTMLCanvasElement>()

// Inverse elliptical square-to-disc map. Keep the centre near its original
// coordinates so a portrait or a logo there stays undistorted. Rasterize once.
function fit(art: Art) {
  const prior = rounds.get(art)
  if (prior) return prior
  const canvas = document.createElement("canvas")
  const n = 896
  canvas.width = canvas.height = n
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!
  ctx.imageSmoothingQuality = "high"
  const scale = n / Math.max(art.width, art.height)
  const w = art.width * scale,
    h = art.height * scale
  if (w !== h) {
    ctx.filter = "blur(24px)"
    ctx.drawImage(art, -50, -50, n + 100, n + 100)
    ctx.filter = "none"
  }
  ctx.drawImage(art, (n - w) / 2, (n - h) / 2, w, h)
  const src = ctx.getImageData(0, 0, n, n).data
  const out = ctx.createImageData(n, n)
  const sample = (a: number, b: number) => {
    const d = 2 + a * a - b * b,
      k = 2 * Math.SQRT2 * a
    return (Math.sqrt(Math.max(0, d + k)) - Math.sqrt(Math.max(0, d - k))) * 0.5
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let u = ((x + 0.5) * 2) / n - 1,
        v = ((y + 0.5) * 2) / n - 1
      const r2 = u * u + v * v
      if (r2 > 1.015) continue
      const norm = Math.max(1, Math.sqrt(r2))
      u /= norm
      v /= norm
      const blend = Math.min(1, r2 * r2)
      const px = Math.max(0, Math.min(n - 1.001, ((1 + u + (sample(u, v) - u) * blend) * n) / 2 - 0.5))
      const py = Math.max(0, Math.min(n - 1.001, ((1 + v + (sample(v, u) - v) * blend) * n) / 2 - 0.5))
      const a = px | 0,
        b = py | 0,
        t = px - a,
        q = py - b
      const idx = 4 * (b * n + a),
        dest = 4 * (y * n + x)
      for (let i = 0; i < 4; i++) {
        const o = idx + i,
          p = o + 4 * n
        out.data[dest + i] =
          (src[o] * (1 - t) + src[o + 4] * t) * (1 - q) + (src[p] * (1 - t) + src[p + 4] * t) * q
      }
    }
  ctx.putImageData(out, 0, 0)
  rounds.set(art, canvas)
  return canvas
}

export function roundCover(s: Scene, x: number, y: number, r: number) {
  const c = s.ctx
  // The site passes a focus-cropped square for crop and the untouched image for fit.
  const art = s.circleFit === "crop" ? s.cover : fit(s.originalCover ?? s.cover)
  const a = Math.min(art.width, art.height)
  c.save()
  c.beginPath()
  c.arc(x, y, r, 0, 2 * Math.PI)
  c.clip()
  c.imageSmoothingQuality = "high"
  c.drawImage(art, (art.width - a) / 2, (art.height - a) / 2, a, a, x - r, y - r, 2 * r, 2 * r)
  c.restore()
}
