import type { Scene } from "./types"
import { lettering, placeLabel } from "./lettering"
import { roundCover } from "./round-cover"

function caption(
  s: Scene,
  role: "title" | "artist",
  x: number,
  mid: number,
  width: number,
  px: number,
  room: number
) {
  const title = role === "title",
    ctx = s.ctx
  const text = s[role].trim().replace(/\s+/g, " ")
  const { font, scale, visible } = lettering(
    s,
    role,
    (title ? "800 " : "500 ") + px + "px Manrope,Arial,sans-serif"
  )
  if (!visible || !text) return
  ctx.save()
  ctx.font = font
  ctx.textAlign = "center"
  ctx.textBaseline = "alphabetic"
  const m = ctx.measureText(text)
  ctx.restore()
  const actualWidth = m.actualBoundingBoxLeft + m.actualBoundingBoxRight
  const actualHeight = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
  if (actualWidth <= 0 || actualHeight <= 0) return
  const limit = Math.min(width / Math.max(m.width, actualWidth), room / actualHeight)
  const fit = Math.min(limit, Math.min(1, limit) * scale)
  placeLabel(
    s,
    role,
    title ? "#fff5fb" : "#eec8d4",
    x + ((m.actualBoundingBoxRight - m.actualBoundingBoxLeft) * fit) / 2,
    mid,
    actualWidth * fit,
    actualHeight * fit,
    () => {
      ctx.font = font
      ctx.textAlign = "center"
      ctx.textBaseline = "alphabetic"
      ctx.translate(x, mid)
      ctx.scale(fit, fit)
      ctx.fillText(text, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
    }
  )
}

export function pulseRing(s: Scene) {
  const { w, h, ctx: c, accent, audio } = s
  const wide = w > h,
    tall = w < h,
    square = w === h,
    feed = 5 * w === 4 * h
  const hasTitle = !!s.title.trim() && s.titleVisible !== false
  const hasArtist = !!s.artist.trim() && s.artistVisible !== false
  const clean = !hasTitle && !hasArtist
  const x = wide && !clean ? 680 : w / 2,
    y = clean ? h / 2 : wide ? 270 : feed ? 305 : tall ? 426 : 222
  const radius = clean ? 130 : wide ? 137 : feed ? 138 : tall ? 154 : 114
  const ring = radius * 1.082
  const rms = audio.energy,
    beat = audio.hit
  const rgb = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16))
  const color = (k: number, opacity: number) =>
    "rgba(" +
    rgb.map((v, i) => Math.round(v * k * (i === 0 ? 1 : i === 1 ? 0.37 : 0.69))).join(",") +
    "," +
    opacity +
    ")"
  const halo = c.createRadialGradient(x, y, 0, x, y, radius * (2.08 + 0.07 * rms + 0.05 * beat))
  halo.addColorStop(0, "#1c0c1a")
  halo.addColorStop(0.4, color(0.69, 0.85))
  halo.addColorStop(0.55, color(0.54, 0.84 + 0.1 * beat))
  halo.addColorStop(0.78, color(0.41, 0.44))
  halo.addColorStop(1, color(0.2, 0))
  c.fillStyle = "#160f1c"
  c.fillRect(0, 0, w, h)
  c.fillStyle = halo
  c.fillRect(0, 0, w, h)
  c.beginPath()
  c.arc(x, y, ring - 2, 0, Math.PI * 2)
  c.fillStyle = "#160812b0"
  c.fill()
  roundCover(s, x, y, radius)

  const n = 168
  const paint = c.createLinearGradient(
    x - radius * 0.98,
    y - radius * 1.5,
    x + radius * 0.98,
    y + radius * 1.53
  )
  paint.addColorStop(0, "#fff2e4")
  paint.addColorStop(0.22, accent)
  paint.addColorStop(0.62, accent)
  paint.addColorStop(1, "#ffdde4")
  c.strokeStyle = paint
  c.lineCap = "round"
  c.lineWidth = radius * 0.027
  const bands = audio.spectrum
  const sample = (index: number) => bands[Math.min(bands.length - 1, Math.max(0, index))]
  const amp = (k: number) => sample(k) * 0.6 + (sample(k - 1) + sample(k + 1)) * 0.2
  const extent = Math.min(radius * 0.61, Math.min(x, w - x, y, h - y) - ring - 9)
  c.beginPath()
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n
    const position = Math.abs(1 - (2 * i) / n) * (bands.length - 1)
    const lo = Math.floor(position),
      f = position - lo
    // Interpolate neighbours to limit jagged peaks while retaining individual bands.
    const v = amp(lo) * (1 - f) + amp(lo + 1) * f
    const length =
      3 +
      extent * Math.min(1, 0.34 * rms + 0.15 * beat + 0.86 * v + 0.16 * audio.bass * (1 - Math.cos(a)) * 0.5)
    const dx = Math.sin(a),
      dy = -Math.cos(a)
    c.moveTo(x + dx * ring, y + dy * ring)
    c.lineTo(x + dx * (ring + length), y + dy * (ring + length))
  }
  c.stroke()
  if (clean) return
  const center = wide ? 221 : 270,
    width = wide ? 371 : 475
  const titleY = wide ? 230 : feed ? 574 : tall ? 751 : 461,
    artistY = wide ? 315 : feed ? 631 : tall ? 830 : 507
  const only = wide ? 270 : feed ? 598 : tall ? 785 : 480
  caption(
    s,
    "title",
    center,
    hasArtist ? titleY : only,
    width,
    wide ? 70 : square ? 40 : feed ? 53 : 67,
    square ? 48 : feed ? 54 : 82
  )
  caption(
    s,
    "artist",
    center,
    hasTitle ? artistY : only,
    width,
    square ? 21 : feed ? 25 : 28,
    square ? 27 : feed ? 32 : 38
  )
}
