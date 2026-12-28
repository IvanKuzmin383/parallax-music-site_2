import type { Scene } from "./types"
import { lettering, placeLabel } from "./lettering"

type Ctx = CanvasRenderingContext2D
type Ink = string | CanvasGradient
type Align = "left" | "center" | "right"
const pi = Math.PI
const bold = "800 100px Manrope, Arial, sans-serif"
const regular = "500 100px Manrope, Arial, sans-serif"
const serif = 'italic 100px Georgia, "Times New Roman", serif'
const mono = 'bold 100px "Courier New", monospace'
const white = "#fffefa"
const unit = (v: number) => Math.min(1, Math.max(0, v))
const played = (s: Scene) => (s.duration > 0 ? unit(s.t / s.duration) : 0)
const rgb = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
function mix(a: string, b: string, fraction: number) {
  const end = rgb(b)
  return (
    "#" +
    rgb(a)
      .map((v, i) =>
        Math.round(v + (end[i] - v) * fraction)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  )
}
function contrast(color: string) {
  const [r, g, b] = rgb(color).map((x) => Math.pow(x / 255, 2.2))
  return 0.213 * r + 0.715 * g + 0.072 * b > 0.22 ? "#101019" : white
}
function rect(c: Ctx, color: Ink, x: number, y: number, w: number, h: number, r = 0) {
  c.fillStyle = color
  if (!r) c.fillRect(x, y, w, h)
  else {
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fill()
  }
}
function dot(c: Ctx, color: Ink, x: number, y: number, r: number) {
  c.beginPath()
  c.arc(x, y, r, 0, 2 * pi)
  c.fillStyle = color
  c.fill()
}
function line(c: Ctx, color: Ink, x: number, y: number, x2: number, y2: number, width = 1) {
  c.strokeStyle = color
  c.lineWidth = width
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(x2, y2)
  c.stroke()
}
function clock(t: number) {
  return [Math.floor(t / 60), Math.floor(t % 60)].map((n) => String(n).padStart(2, "0")).join(":")
}

// Use graphemes for Cyrillic stress marks and accented letters. Fall back to
// code points on older browsers without Intl.Segmenter.
const segmenter =
  typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null
function glyphs(text: string) {
  return segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text)
}
function hasLabels(s: Scene) {
  return (
    (!!s.title.trim() && lettering(s, "title", bold).visible) ||
    (!!s.artist.trim() && lettering(s, "artist", regular).visible)
  )
}

// Use at most two lines. Keep whole words where possible and split an
// oversized unbroken name between graphemes before applying the final fit.
function lines(c: Ctx, value: string, limit: number) {
  const title = value.trim().replace(/\s+/g, " ")
  const measured = c.measureText(title).width
  if (measured <= limit) return [title]
  const spaces = [...title.matchAll(/ /g)].map((m) => m.index!)
  if (!spaces.length) {
    if (measured <= limit * 1.6) return [title]
    const parts = glyphs(title)
    if (parts.length < 12) return [title]
    const mid = Math.ceil(parts.length / 2)
    return [parts.slice(0, mid).join(""), parts.slice(mid).join("")]
  }
  const mid = title.length / 2
  const cut = spaces.reduce((a, b) => (Math.abs(a - mid) < Math.abs(b - mid) ? a : b))
  return [title.slice(0, cut), title.slice(cut + 1)]
}
function type(
  c: Ctx,
  value: string,
  x: number,
  cy: number,
  width: number,
  size: number,
  color: string,
  font = bold,
  align: Align = "left",
  tracking = 0,
  fit?: { scale: number; height: number; s: Scene; field: "title" | "artist" },
) {
  if (!value.trim()) return
  c.save()
  c.font = font
  c.fillStyle = color
  c.letterSpacing = tracking + "px"
  c.textAlign = "left"
  c.textBaseline = "alphabetic"
  const rows = fit ? lines(c, value, (142 * width) / size) : [value]
  const stats = rows.map((str) => c.measureText(str))
  const widths = stats.map((m) => Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight))
  // Keep the original breaks, including when a width-constrained label shrinks.
  const widthLimit = width / Math.max(...widths)
  const baseScale = Math.min(size / (rows.length * 100), widthLimit)
  const inkHeight = Math.max(1, ...stats.map((m) => m.actualBoundingBoxAscent + m.actualBoundingBoxDescent))
  const step = Math.max(103, inkHeight + 3)
  const height = (i: number) => Math.max(1, stats[i].actualBoundingBoxAscent + stats[i].actualBoundingBoxDescent)
  const blockHeight = (rows.length - 1) * step + (height(0) + height(rows.length - 1)) / 2
  const firstCentre = (height(0) - blockHeight) / 2
  const scale = fit ? Math.min(baseScale * fit.scale, widthLimit, fit.height / blockHeight) : baseScale
  const draw = () => {
    c.font = font
    c.letterSpacing = tracking + "px"
    c.textAlign = "left"
    c.textBaseline = "alphabetic"
    c.translate(x, cy)
    c.scale(scale, scale)
    stats.forEach((m, i) => {
      const leftover = width / scale - widths[i]
      const left = align === "left" ? 0 : align === "right" ? leftover : leftover / 2
      const base = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 + firstCentre + i * step
      c.fillText(rows[i], left + m.actualBoundingBoxLeft, base)
    })
  }
  if (fit) {
    const span = Math.max(...widths) * scale
    const cx = x + (align === "left" ? span / 2 : align === "right" ? width - span / 2 : width / 2)
    placeLabel(fit.s, fit.field, color, cx, cy, span, blockHeight * scale, draw)
  } else draw()
  c.restore()
}
function credit(
  s: Scene,
  field: "title" | "artist",
  x: number,
  cy: number,
  width: number,
  size: number,
  height: number,
  color: string,
  fallback: string,
  align: Align,
  tracking: number,
  uppercase = false,
) {
  const { font, scale, visible } = lettering(s, field, fallback)
  if (!visible) return
  const value = uppercase ? s[field].toUpperCase() : s[field]
  type(s.ctx, value, x, cy, width, size, color, font, align, tracking, { scale, height, s, field })
}
function art(s: Scene, x: number, y: number, size: number, radius = 0) {
  const c = s.ctx
  c.save()
  if (radius) {
    c.beginPath()
    c.roundRect(x, y, size, size, radius)
    c.clip()
  }
  // The host has already cropped the square according to the user's focus.
  c.drawImage(s.cover, x, y, size, size)
  c.restore()
}

// A full-bleed photograph opposite an ivory page with stacked spectral contours.
function splitScreen(s: Scene) {
  const { ctx: c, w, h, audio, t, accent, duration } = s
  const wide = w > h,
    square = w === h,
    feed = w * 5 === h * 4,
    ink = "#201f1b",
    paper = "#f2efe6"
  const accentInk = mix(accent, ink, contrast(accent) === white ? 0.06 : 0.28)
  rect(c, paper, 0, 0, w, h)
  art(s, 0, 0, square ? 276 : feed ? 296 : 540)
  const x = wide ? 574 : square ? 300 : feed ? 316 : 33,
    end = w - (square || feed ? 23 : 33),
    span = end - x
  const head = wide ? 54 : square ? 42 : feed ? 51 : 577
  c.save()
  c.strokeStyle = ink
  c.lineWidth = 1.5
  for (const px of [x + 9, x + 19]) {
    c.beginPath()
    c.arc(px, head, 8.2, 0, 2 * pi)
    c.stroke()
  }
  c.restore()
  type(c, "STEREO", x + 40, head, 75, 11, ink, bold, "left", 14)
  if (s.timer !== false) type(c, clock(t) + " / " + clock(duration), end - 108, head, 108, 12, ink, mono, "right")
  line(c, ink, x, head + 23, end, head + 23)
  credit(
    s,
    "title",
    x,
    wide ? 176 : square ? 143 : feed ? 155 : 663,
    span,
    wide ? 121 : square ? 76 : feed ? 79 : 109,
    wide ? 132 : square ? 108 : feed ? 117 : 114,
    ink,
    serif,
    "left",
    -4,
  )
  credit(
    s,
    "artist",
    x,
    wide ? 267 : square ? 223 : feed ? 244 : 746,
    span,
    square || feed ? 21 : 24,
    38,
    ink,
    bold,
    "left",
    6,
    true,
  )
  const left = wide ? x : 28,
    width = w - left - (wide ? 33 : 28)
  const bottom = h - (square ? 43 : 48)
  const drawHeight = wide ? (hasLabels(s) ? 152 : 316) : square ? 175 : feed ? 245 : hasLabels(s) ? 113 : 222
  // Spline through logarithmic bins. Lower traces blend toward the raw waveform.
  const n = 64
  for (let j = 0; j < 10; j++) {
    const row = j / 9
    const base = bottom - (1 - row) * drawHeight * 0.41
    const peak = (i: number) => {
      const bin = Math.abs(i - 4 * j + n) % n
      const amp = audio.spectrum[bin] * 0.64 + audio.spectrum[Math.max(0, bin - 1)] * 0.36
      const wave = audio.wave[i * 4]
      return base - drawHeight * Math.sin((pi * i) / (n - 1)) * (0.67 * amp * (1 - row * 0.74) + 0.18 * row * wave)
    }
    c.beginPath()
    c.moveTo(left, base)
    for (let i = 1; i < n; i++) {
      const px = left + (i * width) / (n - 1)
      const py = peak(i)
      if (i === n - 1) c.lineTo(px, py)
      else c.quadraticCurveTo(px, py, px + (0.5 * width) / (n - 1), (py + peak(i + 1)) * 0.5)
    }
    const color = j % 3 === 0 ? accentInk : ink
    c.strokeStyle = color
    c.lineWidth = j % 3 === 0 ? 2.2 : 1.15
    c.stroke()
  }
  if (s.timer !== false) {
    line(c, ink, left, bottom + 21, left + width, bottom + 21, 0.65)
    dot(c, accentInk, left + width * played(s), bottom + 21, 4.5)
  }
}

// Meter geometry follows the voltage scale: 0 VU = 100%, +3 VU ≈ 141%.
function meter(c: Ctx, x: number, y: number, width: number, level: number, channel: string, accent: string) {
  c.save()
  c.translate(x, y)
  c.scale(width / 240, width / 240)
  const ink = "#342519",
    red = "#b23b1e"
  rect(c, "#534e45", 0, 1.3, 240, 139, 8)
  rect(c, "#0b0c0b", 0, 0, 240, 139, 8)
  const light = c.createRadialGradient(120, 54, 10, 120, 54, 150)
  light.addColorStop(0, "#fff2c9")
  light.addColorStop(0.64, "#ecd19a")
  light.addColorStop(1, "#98682d")
  rect(c, light, 6, 6, 228, 127, 4)
  c.beginPath()
  c.roundRect(6, 6, 228, 127, 4)
  c.clip()
  const pivot = 147,
    theta = (fraction: number) => -2.44 + 1.738 * fraction
  const db = (v: number) => Math.pow(10, (v - 3) / 20)
  const point = (v: number, r: number) => [120 + r * Math.cos(theta(v)), pivot + r * Math.sin(theta(v))] as const
  const mark = (v: number, r: number, len: number, thickness: number, col: string) => {
    const a = point(v, r),
      b = point(v, r + len)
    line(c, col, a[0], a[1], b[0], b[1], thickness)
  }
  const arc = (a: number, b: number, r: number, weight: number, col: string) => {
    c.beginPath()
    c.arc(120, pivot, r, theta(a), theta(b))
    c.lineWidth = weight
    c.strokeStyle = col
    c.stroke()
  }
  arc(0, db(0), 107, 1.25, ink)
  arc(db(0), 1, 107, 4, red)
  arc(0, db(0), 97, 0.75, ink)
  for (let i = 0; i <= 50; i++) mark(i * 0.02 * db(0), 97, i % 5 === 0 ? -5 : -2.3, i % 5 === 0 ? 0.85 : 0.5, ink)
  for (const v of [20, 40, 60, 80, 100]) {
    const [tx, ty] = point(v * 0.01 * db(0), 85)
    type(c, String(v), tx - 9, ty, 18, 6.4, ink, bold, "center")
  }
  for (let v = -10; v < 3; v += 0.5) mark(db(v), 108, 3, 0.6, v < 0 ? ink : red)
  for (const v of [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3]) {
    const f = db(v),
      col = v >= 0 ? red : ink
    mark(f, 106, 9, 1.35, col)
    const [tx, ty] = point(f, 123)
    const str = v > 0 ? "+" + v : String(v).replace("-", "−")
    type(c, str, tx - 9, ty, 18, 9.1, col, bold, "center")
  }
  type(c, "VU", 75, 88, 90, 16, ink, bold, "center", 6)
  type(c, channel, 18, 115, 48, 9, ink, bold, "left", 13)
  type(c, "dB", 184, 115, 38, 9, ink, bold, "right", 2)
  const tip = point(unit(level) * 0.985, 115)
  line(c, "#5d341754", 122, pivot, tip[0] + 2, tip[1] + 2, 2)
  line(c, "#171614", 120, pivot, tip[0], tip[1], 1.45)
  dot(c, "#191817", 120, 145, 28)
  dot(c, "#393329", 120, 145, 25)
  dot(c, mix(accent, "#d99d52", 0.8), 120, 145, 20)
  const shade = c.createLinearGradient(0, 6, 0, 133)
  shade.addColorStop(0, "#2e170864")
  shade.addColorStop(0.12, "#2e170800")
  shade.addColorStop(0.89, "#2e170800")
  shade.addColorStop(1, "#2e170836")
  rect(c, shade, 6, 6, 228, 127)
  c.restore()
}
function analog(s: Scene) {
  const { ctx: c, w, h, audio, accent } = s
  const wide = w > h,
    square = w === h,
    feed = w * 5 === h * 4,
    gold = "#dfc296"
  const metal = c.createLinearGradient(0, 0, 0, h)
  metal.addColorStop(0, "#343432")
  metal.addColorStop(0.3, "#222322")
  metal.addColorStop(1, "#151616")
  rect(c, metal, 0, 0, w, h)
  for (let i = 0; i < h; i += 2) rect(c, i % 6 === 0 ? "#ffffff06" : "#00000012", 0, i, w, 0.6)
  const bare = !hasLabels(s)
  const side = wide ? (bare ? 432 : 385) : square ? 238 : feed ? (bare ? 374 : 304) : bare ? 490 : 400
  const x = wide ? (bare ? 37 : 61) : square ? 27 : (w - side) / 2,
    y = wide ? (bare ? 54 : 34) : square ? 59 : feed ? 70 : 107
  rect(c, "#ffffff28", x - 4, y - 4, side + 8, side + 9, 4)
  rect(c, "#0b0c0c", x - 4, y - 4, side + 8, side + 8, 4)
  art(s, x, y, side, 2)
  const tx = wide ? 38 : square ? 286 : 43,
    tw = wide ? 431 : square ? 226 : 454
  credit(
    s,
    "title",
    tx,
    wide ? 459 : square ? 163 : feed ? 411 : 565,
    tw,
    wide ? 38 : square ? 46 : feed ? 42 : 53,
    wide ? 50 : square ? 76 : feed ? 54 : 70,
    "#fff6e3",
    bold,
    "center",
    -3,
  )
  credit(
    s,
    "artist",
    tx,
    wide ? 504 : square ? 226 : feed ? 460 : 623,
    tw,
    wide ? 20 : square || feed ? 21 : 24,
    wide ? 30 : 36,
    gold,
    regular,
    "center",
    4,
  )
  const labelX = wide ? 536 : square ? 287 : 31,
    labelY = wide ? 31 : square ? 81 : feed ? 35 : 59,
    labelWidth = wide ? 370 : square ? 225 : 478
  type(c, "Hi-Fi", labelX, labelY, 82, 27, gold, serif)
  type(c, "STEREO", labelX + 65, labelY + 2, labelWidth - 83, 12, gold, bold, "right", 19)
  dot(c, "#080909", labelX + labelWidth - 5, labelY + 2, 6.5)
  dot(c, mix(accent, "#ffb245", 0.57), labelX + labelWidth - 5, labelY + 2, 4.2)
  dot(c, "#fff3c9", labelX + labelWidth - 6, labelY + 1, 1.6)
  if (wide) {
    line(c, "#ffffff1b", 505, 30, 505, h - 30)
    meter(c, 536, 57, 370, audio.left, "LEFT", accent)
    meter(c, 536, 282, 370, audio.right, "RIGHT", accent)
  } else {
    const meterY = square ? 329 : feed ? 497 : 685
    line(c, "#ffffff20", 25, meterY - 17, w - 25, meterY - 17)
    meter(c, 23, meterY, 241, audio.left, "LEFT", accent)
    meter(c, 276, meterY, 241, audio.right, "RIGHT", accent)
  }
  if (s.timer === false) return
  const px = wide ? 536 : 32,
    sw = wide ? 370 : 476,
    py = wide ? 518 : square ? 506 : feed ? 655 : 882
  const tick = mix(accent, "#ffb555", 0.69)
  type(c, clock(s.t), px, py, 53, 14, gold, mono)
  type(c, clock(s.duration), px + sw - 53, py, 53, 14, gold, mono, "right")
  const step = (sw - 121) / 48,
    elapsed = played(s)
  for (let i = 0; i < 48; i++) {
    const length = i % 4 === 0 ? 14 : 7
    rect(c, i / 48 < elapsed ? tick : "#625b4f", px + 60 + i * step, py - length * 0.5, 2, length)
  }
}

// A tiny sample per image supplies the dominant hue and a lighter, more chromatic highlight.
const colors = new WeakMap<Scene["cover"], [string, string]>()
function palette(cover: Scene["cover"]): [string, string] {
  const prior = colors.get(cover)
  if (prior) return prior
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 12
  const c = canvas.getContext("2d")!
  c.drawImage(cover, 0, 0, 12, 12)
  const bytes = c.getImageData(0, 0, 12, 12).data
  const sum = [0, 0, 0],
    bright = [0, 0, 0]
  let total = 0
  for (let i = 0; i < bytes.length; i += 4) {
    const r = bytes[i],
      g = bytes[i + 1],
      b = bytes[i + 2]
    const weight = (Math.max(r, g, b) - Math.min(r, g, b) + 8) ** 2 * (r + g + b + 60)
    total += weight
    for (let k = 0; k < 3; k++) {
      sum[k] += bytes[i + k] / 144
      bright[k] += bytes[i + k] * weight
    }
  }
  const hex = (v: number[]) => "#" + v.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")
  const pair: [string, string] = [hex(sum), hex(bright.map((v) => v / total))]
  colors.set(cover, pair)
  return pair
}
function light(c: Ctx, x: number, y: number, rx: number, ry: number, angle: number, color: string, power: number) {
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.scale(rx / 100, ry / 100)
  const wash = c.createRadialGradient(0, 0, 0, 0, 0, 100)
  wash.addColorStop(0, color)
  wash.addColorStop(0.38, color + "b5")
  wash.addColorStop(0.78, color + "25")
  wash.addColorStop(1, color + "00")
  c.globalAlpha = unit(power)
  rect(c, wash, -100, -100, 200, 200)
  c.restore()
}
function gradient(s: Scene) {
  const { ctx: c, w, h, cover, audio, t, accent } = s
  const [base, dye] = palette(cover)
  const wide = w > h,
    square = w === h,
    feed = w * 5 === h * 4,
    flow = 0.5 + 0.5 * Math.sin(t * 0.55)
  const azure = mix(dye, "#749ffc", 0.54)
  const sky = mix(base, "#100d29", 0.79)
  const pink = mix(accent, "#db98f4", 0.43)
  rect(c, sky, 0, 0, w, h)
  light(c, w * (0.12 + 0.32 * flow), h * 0.18, w * 0.86, h * 0.63, -0.43, azure, 0.69 + 0.26 * audio.mid)
  light(c, w * (0.93 - 0.21 * flow), h * 0.12, w * 0.42, h * 0.87, 0.55, pink, 0.74 + 0.21 * audio.high)
  light(c, w * 0.48, h * 0.57, w * 0.9, h * 0.42, -0.3, sky, 0.94)
  const horizon = wide ? 411 : square ? 459 : feed ? 589 : 784
  const height = square ? 34 : wide ? 57 : feed ? 44 : 74
  light(c, w * 0.18, horizon, w * 0.86, height * (2.5 + audio.energy), 0.15, pink, 0.79)
  light(c, w * (0.66 + 0.23 * flow), horizon, w * 0.76, height * (2.45 + audio.bass), -0.15, azure, 0.93)
  light(c, w * flow, horizon, w * 0.56, height * 0.97, -0.25, mix(accent, white, 0.4), 0.38 + 0.36 * audio.hit)
  // Smooth, close-set lines form a moving silk ribbon below the title.
  c.save()
  c.globalCompositeOperation = "screen"
  for (let i = 0; i < 18; i++) {
    const u = i / 17
    c.beginPath()
    for (let j = 0; j <= 96; j++) {
      const fraction = j / 96
      const p = pi * fraction
      const index = Math.min(63, Math.floor(fraction * 64))
      const level = (audio.spectrum[index] + audio.spectrum[Math.min(63, index + 1)]) / 2
      const y =
        horizon +
        height *
          ((0.46 + audio.bass * 0.4) * Math.sin(p * 2 + t * 1.1 + u * 1.8) +
            (0.17 + audio.mid * 0.35) * Math.sin(p * 4 - t * 0.66 - u * 2.7) +
            (u - 0.5) * 0.49 +
            (level - 0.42) * 0.19 * Math.sin(p))
      if (j === 0) c.moveTo(0, y)
      else c.lineTo(fraction * w, y)
    }
    c.lineWidth = i === 0 || i === 17 ? 1.3 : 0.85
    c.strokeStyle = i === 0 || i === 17 ? "#fff5efb9" : "#f9eaff59"
    c.stroke()
  }
  c.restore()
  const withLabels = hasLabels(s)
  const cx = wide && withLabels ? 237 : w / 2
  const cy = withLabels ? (wide ? 223 : square ? 169 : feed ? 232 : 324) : horizon / 2
  const side = (wide ? 298 : square ? 241 : feed ? 297 : 357) * (1 + 0.017 * audio.bass)
  light(c, cx, cy + side * 0.37, side * 0.88, side * 0.49, 0, "#0e0b21", 0.95)
  rect(c, "#ffffff6b", cx - side / 2 - 1, cy - side / 2 - 1, side + 2, side + 2, 10)
  art(s, cx - side / 2, cy - side / 2, side, 9)
  const left = wide ? 464 : 30,
    span = wide ? 439 : w - 60
  credit(
    s,
    "title",
    left,
    wide ? 191 : square ? 341 : feed ? 430 : 588,
    span,
    wide ? 77 : square ? 44 : feed ? 52 : 62,
    wide ? 96 : square ? 60 : feed ? 70 : 82,
    white,
    bold,
    wide ? "left" : "center",
    -4,
  )
  credit(
    s,
    "artist",
    left,
    wide ? 269 : square ? 391 : feed ? 490 : 655,
    span,
    wide ? 32 : square ? 21 : feed ? 23 : 27,
    wide ? 46 : square ? 30 : feed ? 35 : 40,
    "#f3edff",
    regular,
    wide ? "left" : "center",
    2,
  )
}

// Each letter reacts independently. Fit the full-motion ink once, including
// italic overhangs and descenders, so the drag target stays still on a beat.
function kinetic(s: Scene, x: number, y: number, width: number, height: number, color: string) {
  const { ctx: c, title, audio } = s
  const { font, scale, visible } = lettering(s, "title", bold)
  if (!visible || !title.trim()) return
  c.save()
  c.font = font
  c.letterSpacing = "0px"
  c.textAlign = "left"
  c.textBaseline = "alphabetic"
  const linesOfText = lines(c, title.toUpperCase(), Math.max(500, (120 * width) / height))
  const boxWidth = Math.min(width * scale, width + 16)
  const maxHeight = Math.min(height * scale, height + 18)
  const lineHeight = maxHeight / linesOfText.length
  const gap = 0.04 * lineHeight
  const rows = linesOfText.map((text) => {
    const letters = glyphs(text)
    let cursor = 0,
      left = Infinity,
      right = -Infinity,
      ascent = 1,
      descent = 0
    const offsets = letters.map((letter) => {
      const metrics = c.measureText(letter)
      const offset = cursor
      left = Math.min(left, offset - metrics.actualBoundingBoxLeft)
      right = Math.max(right, offset + metrics.actualBoundingBoxRight)
      ascent = Math.max(ascent, metrics.actualBoundingBoxAscent)
      descent = Math.max(descent, metrics.actualBoundingBoxDescent)
      cursor += metrics.width
      return offset
    })
    const sx = boxWidth / Math.max(1, right - left)
    const sy = Math.min((lineHeight - gap) / (ascent + descent), sx * 2.25)
    return { letters, offsets, left, ascent, sx, sy, inkHeight: (ascent + descent) * sy }
  })
  c.restore()

  const cx = x + width / 2,
    cy = y + height / 2
  const boxHeight = rows.reduce((sum, row) => sum + row.inkHeight, 0) + gap * (rows.length - 1)
  placeLabel(s, "title", color, cx, cy, boxWidth, boxHeight, () => {
    c.font = font
    c.letterSpacing = "0px"
    c.textAlign = "left"
    c.textBaseline = "alphabetic"
    let top = cy - boxHeight / 2
    for (const { letters, offsets, left, ascent, sx, sy, inkHeight } of rows) {
      const baseline = top + ascent * sy
      letters.forEach((letter, i) => {
        const bin = Math.floor((i * 58) / letters.length)
        const power = (audio.spectrum[bin] + audio.spectrum[bin + 2] + audio.spectrum[bin + 4]) / 3
        c.save()
        c.translate(cx - boxWidth / 2 + (offsets[i] - left) * sx, baseline)
        c.scale(sx, sy * unit(0.79 + 0.15 * power + 0.06 * audio.hit))
        c.fillText(letter, 0, 0)
        c.restore()
      })
      top += inkHeight + gap
    }
  })
}
function typography(s: Scene) {
  const { ctx: c, w, h, accent, audio } = s
  const wide = w > h,
    square = w === h,
    feed = w * 5 === h * 4
  const bg = mix(accent, "#ffefe1", 0.06),
    ink = contrast(bg)
  rect(c, bg, 0, 0, w, h)
  const bare = !hasLabels(s)
  const edge = wide ? 23 : 21
  const side = bare ? Math.min(w - 42, h - 92) : wide ? 494 : square ? 272 : feed ? 406 : 498
  const ax = bare || feed ? (w - side) / 2 : edge
  const ay = bare ? (h - side - 48) / 2 : wide ? edge : square ? 247 : feed ? 174 : 328
  art(s, ax, ay, side)
  const tx = wide ? 536 : edge,
    tw = w - edge - tx
  kinetic(s, tx, wide ? 15 : 16, tw, wide ? 287 : square ? 205 : feed ? 136 : 285, ink)
  const start = bare ? ax : wide ? 541 : square ? 312 : edge,
    span = bare ? side : w - start - edge
  const y = bare ? ay + side + 31 : wide ? 332 : square ? 270 : feed ? 603 : 855
  const size = wide ? 12 : square ? 8 : 9
  for (let i = 0; i < 64; i++) {
    const shape = 1 + size * audio.spectrum[i]
    rect(c, ink, start + (i * span) / 64, y - shape, (span / 64) * 0.55, 2 * shape)
  }
  credit(
    s,
    "artist",
    start,
    wide ? 429 : square ? 405 : feed ? 640 : 904,
    span,
    wide ? 90 : square ? 69 : feed ? 42 : 56,
    wide ? 134 : square ? 108 : feed ? 48 : 68,
    ink,
    bold,
    wide || square ? "left" : "center",
    -4,
    true,
  )
}

// Disciplined FM identity: bold masthead, calibrated tuning strip and a live scope.
function fmDial(c: Ctx, x: number, y: number, width: number, mark: string) {
  line(c, white, x, y + 1, x + width, y + 1)
  line(c, white, x, y + 78, x + width, y + 78)
  for (let i = 0; i <= 100; i++) {
    const px = x + (i * width) / 100
    const major = i % 10 === 0,
      mid = i % 5 === 0
    line(c, white, px, y + 8, px, y + (major ? 34 : mid ? 26 : 18), major ? 1.85 : 0.82)
    if (major) {
      const left = Math.max(x, Math.min(x + width - 32, px - 16))
      type(
        c,
        String(88 + i / 5),
        left,
        y + 55,
        32,
        12.5,
        white,
        mono,
        i === 0 ? "left" : i === 100 ? "right" : "center",
      )
    }
  }
  const pin = x + width * 0.53
  rect(c, mark, pin - 2, y, 4, 78)
  c.fillStyle = mark
  c.beginPath()
  c.moveTo(pin - 8, y - 1)
  c.lineTo(pin + 8, y - 1)
  c.lineTo(pin, y + 13)
  c.closePath()
  c.fill()
}
function radio(s: Scene) {
  const { ctx: c, w, h, t, accent, audio } = s
  const feed = w * 5 === h * 4,
    tall = h > w && !feed,
    wide = w > h
  const blue = "#1637bf",
    signal = mix(accent, "#fff080", 0.36)
  rect(c, blue, 0, 0, w, h)
  const x = wide ? 476 : 31,
    span = w - x - 31,
    y = wide ? 75 : tall ? 81 : feed ? 65 : 59
  type(c, "FM", x, y, 135, 76, white, bold, "left", -6)
  for (let i = 0; i < 3; i++) {
    c.beginPath()
    c.arc(x + 108, y + 1, 19 + i * 12, -0.78, 0.78)
    c.strokeStyle = i === 2 ? signal : white
    c.lineWidth = 6
    c.stroke()
  }
  const statusY = s.timer === false ? y : y - 12
  type(c, "ON AIR", x + span - 119, statusY, 119, 21, white, bold, "right", 2)
  dot(c, signal, x + span - 101, statusY, 5 + 2.6 * audio.hit)
  if (s.timer !== false) type(c, clock(t), x + span - 105, y + 17, 105, 19, white, mono, "right", 4)
  fmDial(c, x, y + (tall ? 62 : 51), span, signal)
  const size = wide ? 413 : tall ? 466 : feed ? 273 : 244,
    ax = wide ? 31 : tall ? 37 : 31,
    ay = wide ? 63 : tall ? 250 : 241
  art(s, ax, ay, size)
  const left = wide ? x : tall ? 31 : feed ? 324 : 297,
    width = w - left - 31
  credit(
    s,
    "title",
    left,
    wide ? 280 : tall ? 775 : feed ? 335 : 308,
    width,
    wide ? 67 : tall ? 60 : 41,
    wide ? 90 : tall ? 72 : 65,
    white,
    bold,
    "left",
    -4,
  )
  credit(
    s,
    "artist",
    left,
    wide ? 353 : tall ? 835 : feed ? 417 : 370,
    width,
    wide ? 28 : tall ? 24 : 20,
    wide ? 44 : tall ? 36 : 32,
    white,
    regular,
    "left",
    1,
  )
  const bare = !hasLabels(s)
  const base = wide ? (bare ? 361 : 442) : tall ? (bare ? 828 : 897) : feed ? 589 : bare ? 362 : 452
  const waveLeft = feed ? 31 : left,
    waveWidth = w - waveLeft - 31
  const amplitude = wide ? 41 : tall ? 33 : feed ? 44 : 29
  c.beginPath()
  const n = audio.wave.length
  for (let i = 0; i < n; i++) {
    const xx = waveLeft + (waveWidth * i) / (n - 1),
      yy = base - audio.wave[i] * amplitude
    if (i === 0) c.moveTo(xx, yy)
    else c.lineTo(xx, yy)
  }
  c.strokeStyle = signal
  c.lineWidth = 2.3
  c.lineJoin = "round"
  c.stroke()
}

export const studioLayouts = { splitScreen, analog, gradient, typography, radio }
