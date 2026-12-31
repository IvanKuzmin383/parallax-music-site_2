import type { Scene } from "./types"
import { lettering, placeLabel } from "./lettering"
import { roundCover } from "./round-cover"

type Pen = Scene["ctx"]
type Box = [x: number, y: number, width: number, height: number]
const tau = Math.PI * 2
// The feed format has its own layout. All measurements are in logical scene units.
function layout(w: number, h: number) {
  return { wide: w > h, feed: w * 5 === h * 4, tall: w < h }
}
function played(s: Scene) {
  return s.duration > 0 ? Math.max(0, Math.min(1, s.t / s.duration)) : 0
}

function rect(g: Pen, color: string | CanvasGradient, x: number, y: number, w: number, h: number) {
  g.fillStyle = color
  g.fillRect(x, y, w, h)
}

function dot(g: Pen, x: number, y: number, radius: number, ink: string) {
  g.beginPath()
  g.arc(x, y, radius, 0, tau)
  g.fillStyle = ink
  g.fill()
}

function mix(a: string, b: string, amount: number) {
  const x = parseInt(a.slice(1), 16),
    y = parseInt(b.slice(1), 16)
  return (
    "rgb(" +
    [16, 8, 0]
      .map((shift) => Math.round(((x >> shift) & 255) * (1 - amount) + ((y >> shift) & 255) * amount))
      .join(",") +
    ")"
  )
}

// Fit within two lines, with the line break closest to the middle of the name.
function label(
  g: Pen,
  value: string,
  box: Box,
  size: number,
  ink: string,
  align: "left" | "center" | "right" = "center",
  style: "bold" | "regular" | "italic" = "bold",
  caption?: [Scene, "title" | "artist"]
) {
  const str = value.trim().replace(/\s+/g, " ")
  if (!str) return
  const [x, y, w, h] = box
  const original =
    style === "italic"
      ? `italic ${size}px Georgia, serif`
      : `${style === "bold" ? 800 : 500} ${size}px Manrope, sans-serif`
  const opts = caption
    ? lettering(caption[0], caption[1], original)
    : { font: original, scale: 1, visible: true }
  if (!opts.visible) return
  const font = (px: number) => opts.font.replace(/\d+(?:\.\d+)?px/, `${px}px`)
  g.save()
  g.font = font(size)
  const fit = (s: string) => (size * w) / Math.max(1, g.measureText(s).width)
  const single = Math.min(size, fit(str), h * 0.84)
  let rows = [str],
    px = single
  if (single < size * 0.72 && h > 32) {
    const mid = str.length / 2
    const split = Array.from(str.matchAll(/ /g)).reduce(
      (best, m) => (Math.abs(m.index! - mid) < Math.abs(best - mid) ? m.index! : best),
      0
    )
    if (split || single < 14) {
      const chars = Array.from(str)
      const half = Math.floor(chars.length / 2)
      const pair = split
        ? [str.slice(0, split), str.slice(split + 1)]
        : [chars.slice(0, half).join(""), chars.slice(half).join("")]
      const two = Math.min(size, h * 0.425, ...pair.map(fit))
      if (two > single * 1.12) {
        rows = pair
        px = two
      }
    }
  }
  // Apply the control to the fitted size so smaller settings affect long names too.
  const widthLimit = Math.min(...rows.map(fit))
  const heightLimit = h * (rows.length === 1 ? 0.84 : 0.425)
  px = Math.max(1, Math.min(px * opts.scale, widthLimit, heightLimit))
  g.font = font(px)
  g.textAlign = align
  g.textBaseline = "middle"
  const tx = x + (align === "left" ? 0 : align === "center" ? w / 2 : w)
  const baseline = (i: number) => y + h / 2 + (i - (rows.length - 1) / 2) * px * 1.13
  // Use the same explicit scale in the hit box and the drawing, even when
  // an italic face overhangs its advance width or font hinting adds a pixel.
  const metrics = rows.map((text, i) => {
    const m = g.measureText(text)
    const stretch = Math.min(1, w / Math.max(1, m.width, m.actualBoundingBoxLeft + m.actualBoundingBoxRight))
    return {
      text,
      stretch,
      y: baseline(i),
      left: tx - m.actualBoundingBoxLeft * stretch,
      right: tx + m.actualBoundingBoxRight * stretch,
      top: baseline(i) - m.actualBoundingBoxAscent,
      bottom: baseline(i) + m.actualBoundingBoxDescent,
    }
  })
  const draw = () => {
    g.font = font(px)
    g.textAlign = align
    g.textBaseline = "middle"
    for (const row of metrics) {
      g.save()
      g.translate(tx, row.y)
      g.scale(row.stretch, 1)
      g.fillText(row.text, 0, 0)
      g.restore()
    }
  }
  if (caption) {
    const bounds = metrics
    const left = Math.min(...bounds.map((b) => b.left)),
      right = Math.max(...bounds.map((b) => b.right))
    const top = Math.min(...bounds.map((b) => b.top)),
      bottom = Math.max(...bounds.map((b) => b.bottom))
    if (right > left && bottom > top)
      placeLabel(...caption, ink, (left + right) / 2, (top + bottom) / 2, right - left, bottom - top, draw)
  } else {
    g.fillStyle = ink
    draw()
  }
  g.restore()
}

function art(s: Scene, x: number, y: number, side: number) {
  s.ctx.drawImage(s.cover, x - side / 2, y - side / 2, side, side)
}

function stamp(sec: number) {
  return [Math.floor(sec / 60), Math.floor(sec % 60)].map((n) => String(n).padStart(2, "0")).join(":")
}

function amplitude(a: Float32Array, position: number) {
  const q = Math.max(0, Math.min(1, position)) * (a.length - 1)
  const i = Math.floor(q)
  return a[i] + (a[Math.min(i + 1, a.length - 1)] - a[i]) * (q - i)
}

// Mirrored bands end at the same frequency on both sides of each corner.
function spectrum(s: Scene) {
  const { ctx: g, w, h, audio, accent, title, artist } = s
  const { wide, tall, feed } = layout(w, h)
  const x = wide ? 267 : 270,
    y = feed ? 298 : tall ? 432 : wide ? 270 : 211
  const side = feed ? 304 : tall ? 358 : wide ? 334 : 270
  const reach = feed ? 49 : tall ? 61 : wide ? 64 : 44
  const field = g.createRadialGradient(x, y, side * 0.4, x, y, side)
  field.addColorStop(0, mix("#101014", accent, 0.14))
  field.addColorStop(1, "#101014")
  rect(g, field, 0, 0, w, h)
  art(s, x, y, side)
  const stroke = mix(accent, "#ffffff", 0.19)
  const pitch = side / audio.spectrum.length
  g.save()
  g.translate(x, y)
  for (let edge = 0; edge < 4; edge++) {
    for (let i = 0; i < audio.spectrum.length; i++) {
      const v = audio.spectrum[edge % 2 ? audio.spectrum.length - i - 1 : i]
      const u = -side / 2 + (i + 0.17) * pitch,
        base = -side / 2 - 7
      const len = 2 + v * reach
      rect(g, stroke, u, base - len, pitch * 0.66, len)
      if (v > 0.18) rect(g, "#ffefe3", u, base - len - 4, pitch * 0.66, 1.3)
    }
    g.rotate(tau / 4)
  }
  g.restore()
  const align = wide ? "left" : "center"
  label(
    g,
    title.toUpperCase(),
    wide ? [551, 188, 362, 128] : feed ? [27, 520, 486, 78] : tall ? [32, 712, 476, 124] : [27, 414, 486, 68],
    wide ? 82 : feed ? 62 : tall ? 91 : 53,
    "#fff6ee",
    align,
    "bold",
    [s, "title"]
  )
  label(
    g,
    artist,
    wide ? [553, 120, 358, 60] : feed ? [32, 14, 476, 61] : tall ? [38, 76, 464, 67] : [30, 483, 480, 42],
    wide ? 32 : feed ? 27 : tall ? 34 : 22,
    "#d7cfc9",
    align,
    "regular",
    [s, "artist"]
  )
  if (s.timer !== false && (wide || tall)) {
    const left = wide ? 556 : 61,
      top = wide ? 373 : feed ? 618 : 867,
      len = wide ? 356 : 418
    rect(g, "#484448", left, top, len, 1.5)
    rect(g, stroke, left, top, len * played(s), 2)
    label(g, stamp(s.t), [left, top + 8, 78, 23], 14, "#ebe7e7", "left", "regular")
    label(g, stamp(s.duration), [left + len - 78, top + 8, 78, 23], 14, "#aba8a7", "right", "regular")
  }
}

// A fixed constellation of sample points. Reflections around the vertical axis
// make the left and right branches touch without a jump at the seam.
function halo(s: Scene) {
  const { ctx: g, w, h, accent, audio } = s
  const { wide, tall, feed } = layout(w, h)
  const x = wide ? 692 : 270,
    y = feed ? 321 : tall ? 458 : wide ? 270 : 265
  const size = feed ? 225 : w === h ? 196 : 246
  const orbit = size * 0.74
  // In the square format, reserve a gap above and below even at full gain.
  const spread = feed ? 43 : w === h ? 26 : 62
  const sky = g.createRadialGradient(x, y, 0, x, y, wide ? 510 : 435)
  sky.addColorStop(0, "#487187")
  sky.addColorStop(0.5, "#18374f")
  sky.addColorStop(1, "#081622")
  rect(g, sky, 0, 0, w, h)
  roundCover(s, x, y, orbit - 7)
  const dots = w === h ? 168 : 216
  for (let k = 0; k < 8; k++) {
    const ratio = k / 7
    g.beginPath()
    for (let i = 0; i < dots; i++) {
      const a = (i * tau) / dots
      const level = amplitude(audio.spectrum, Math.abs(1 - (2 * i) / dots))
      const d = orbit + 4 * audio.bass + ratio * (14 + spread * 0.8 * level)
      const r = (1 - ratio * 0.5) * (0.88 + level * 1.27)
      const dx = x + d * Math.sin(a),
        dy = y - d * Math.cos(a)
      g.moveTo(dx + r, dy)
      g.arc(dx, dy, r, 0, tau)
    }
    g.fillStyle = k === 7 ? mix(accent, "#fcf3df", 0.34) : mix("#fffbe8", "#77bdcd", ratio)
    g.fill()
  }
  label(
    g,
    s.title,
    wide ? [44, 170, 365, 136] : feed ? [31, 552, 478, 96] : tall ? [29, 738, 482, 112] : [31, 460, 478, 68],
    wide ? 84 : feed ? 74 : tall ? 93 : 54,
    "#fff9e8",
    "center",
    "italic",
    [s, "title"]
  )
  label(
    g,
    s.artist.toUpperCase(),
    wide ? [46, 318, 361, 70] : feed ? [36, 26, 468, 64] : tall ? [30, 95, 480, 66] : [36, 13, 468, 49],
    wide ? 22 : feed ? 22 : tall ? 23 : 19,
    "#cfecf4",
    "center",
    "regular",
    [s, "artist"]
  )
}

// Preserve the sign and relative amplitudes of all 256 waveform samples.
function oscilloscope(s: Scene) {
  const { ctx: g, w, h, accent, audio } = s
  const { wide, tall, feed } = layout(w, h)
  const base = feed ? 500 : tall ? 697 : wide ? 394 : 361,
    amp = feed ? 90 : tall ? 125 : wide ? 89 : 103
  const x = wide ? 86 : 46,
    width = w - x * 2
  const mint = "#a4f5c5",
    ink = "#effbef"
  rect(g, "#0b221d", 0, 0, w, h)
  const side = feed ? 242 : tall ? 337 : wide ? 202 : 154
  art(s, tall ? 270 : x + side / 2, feed ? 158 : tall ? 251 : wide ? 153 : 126, side)
  const left = tall ? 40 : x + side + (wide ? 50 : 30),
    end = w - left - x
  label(
    g,
    s.title,
    feed ? [40, 294, 460, 60] : tall ? [40, 440, 460, 80] : [left, wide ? 73 : 60, end, wide ? 98 : 75],
    wide ? 78 : feed ? 48 : tall ? 58 : 45,
    ink,
    tall ? "center" : "left",
    "bold",
    [s, "title"]
  )
  label(
    g,
    s.artist,
    feed ? [40, 355, 460, 41] : tall ? [40, 518, 460, 47] : [left, wide ? 176 : 138, end, 52],
    wide ? 31 : feed ? 22 : tall ? 25 : 22,
    "#95c0af",
    tall ? "center" : "left",
    "regular",
    [s, "artist"]
  )
  for (let i = 0; i <= (wide ? 24 : 12); i++) {
    const dx = x + (width * i) / (wide ? 24 : 12)
    rect(g, "#234139", dx, base - amp, 1, 2 * amp)
    rect(g, "#608473", dx, base - 3, 1, 6)
  }
  for (let i = -3; i <= 3; i++) rect(g, i === 0 ? "#456655" : "#234139", x, base + (amp * i) / 3, width, 1)
  const trace = g.createLinearGradient(x, 0, x + width, 0)
  trace.addColorStop(0, mint)
  trace.addColorStop(0.7, "#e1ffdc")
  trace.addColorStop(1, mix(accent, "#dbffca", 0.35))
  g.save()
  g.lineJoin = "round"
  g.lineCap = "round"
  g.strokeStyle = trace
  g.lineWidth = 2
  g.beginPath()
  const points = audio.wave
  for (let i = 0; i < points.length; i++) {
    const dx = x + (width * i) / (points.length - 1)
    const dy = base - amp * 0.98 * points[i]
    if (i === 0) g.moveTo(dx, dy)
    else g.lineTo(dx, dy)
  }
  g.stroke()
  g.restore()
  dot(g, x + width, base - amp * 0.98 * points[points.length - 1], 3.2, ink)
  const y = base + amp + 26
  for (const [i, n] of [audio.left, audio.right].entries()) {
    const step = (width / 2 - 39) / 22
    const start = x + (width / 2 + 14) * i
    label(g, i === 0 ? "L" : "R", [start, y - 9, 20, 18], 13, mint, "left")
    for (let j = 0; j < 22; j++)
      rect(g, j / 22 < n ? (j >= 18 ? trace : mint) : "#28463c", start + 22 + j * step, y - 4, step * 0.73, 8)
  }
}

// Vertical gates spread around the cover. The bars continue behind its edges.
function frequency(s: Scene) {
  const { ctx: g, w, h, audio, accent, title, artist } = s
  const { wide, tall, feed } = layout(w, h)
  const x = w / 2,
    y = feed ? 338 : tall ? 486 : wide ? 270 : 279
  const side = feed ? 252 : tall ? 308 : wide ? 280 : 236
  const extra = feed ? 76 : tall ? 119 : wide ? 62 : 55
  const base = mix(accent, "#ffffff", 0.84)
  const ink = "#241a21"
  rect(g, base, 0, 0, w, h)
  const pitch = w / audio.spectrum.length
  const palette = g.createLinearGradient(0, y - side / 2 - extra, 0, y + side / 2 + extra)
  palette.addColorStop(0, mix(accent, ink, 0.18))
  palette.addColorStop(0.52, ink)
  palette.addColorStop(1, mix(accent, ink, 0.18))
  for (let i = 0; i < audio.spectrum.length; i++) {
    const dx = pitch * (i + 0.5)
    const tucked = 1 - Math.min(1, Math.max(0, (Math.abs(dx - x) - side * 0.43) / (w * 0.25)))
    const half = side * 0.52 * tucked + 3 + audio.spectrum[i] * (extra + side * 0.36 * (1 - tucked))
    const radius = wide && Math.abs(dx - x) > 160 ? Math.min(half, 116) : half
    rect(g, palette, dx - pitch * 0.36, y - radius, pitch * 0.72, 2 * radius)
  }
  rect(g, base, x - side / 2 - 6, y - side / 2 - 6, side + 12, side + 12)
  art(s, x, y, side)
  label(
    g,
    title.toUpperCase(),
    wide ? [50, 36, 255, 92] : feed ? [32, 25, 476, 93] : tall ? [32, 64, 476, 126] : [27, 16, 486, 68],
    wide ? 61 : feed ? 73 : tall ? 100 : 54,
    ink,
    "left",
    "bold",
    [s, "title"]
  )
  label(
    g,
    artist,
    wide ? [655, 411, 255, 87] : feed ? [32, 556, 476, 76] : tall ? [32, 796, 476, 77] : [27, 468, 486, 55],
    wide ? 35 : feed ? 39 : tall ? 48 : 30,
    ink,
    "right",
    "regular",
    [s, "artist"]
  )
}

// The envelope is the local peak of each sample group. The divider indicates
// elapsed time independently of the changing waveform.
function minimalWave(s: Scene) {
  const { ctx: g, w, h, audio, accent } = s
  const { wide, tall, feed } = layout(w, h)
  const paper = "#f3f1e9",
    ink = "#1c2322",
    muted = "#566565"
  rect(g, paper, 0, 0, w, h)
  const side = wide ? 402 : feed ? 336 : tall ? 414 : 300
  art(s, wide ? 261 : 270, feed ? 205 : tall ? 305 : wide ? 270 : 175, side)
  const x = wide ? 521 : feed ? 86 : tall ? 63 : 40
  const width = wide ? 374 : w - 2 * x
  const y = wide ? 346 : feed ? 548 : tall ? 740 : 449
  label(
    g,
    s.title,
    [x, wide ? 121 : feed ? 388 : tall ? 540 : 334, width, wide ? 100 : feed ? 62 : tall ? 77 : 49],
    wide ? 71 : feed ? 45 : tall ? 57 : 36,
    ink,
    "left",
    "bold",
    [s, "title"]
  )
  label(
    g,
    s.artist,
    [x, wide ? 222 : feed ? 452 : tall ? 617 : 383, width, feed ? 40 : tall || wide ? 53 : 33],
    wide ? 27 : feed ? 22 : tall ? 25 : 18,
    muted,
    "left",
    "regular",
    [s, "artist"]
  )
  const bins = 80,
    step = width / bins,
    amp = feed ? 35 : tall ? 41 : wide ? 38 : 22
  const progress = s.timer === false ? 1 : played(s)
  for (let i = 0; i < bins; i++) {
    let peak = 0
    for (
      let j = Math.floor((i * audio.wave.length) / bins);
      j < Math.floor(((i + 1) * audio.wave.length) / bins);
      j++
    ) {
      peak = Math.max(peak, Math.abs(audio.wave[j]))
    }
    const bar = 1.6 + amp * peak
    rect(g, i / bins < progress ? ink : "#a7afaa", x + (i + 0.24) * step, y - bar, step * 0.52, bar * 2)
  }
  if (s.timer === false) return
  const pos = x + progress * width,
    marker = mix(accent, ink, 0.16)
  rect(g, marker, pos - 1, y - amp - 5, 2, amp * 2 + 10)
  dot(g, pos, y - amp - 5, 3.5, marker)
  label(g, stamp(s.t), [x, y + amp + 16, 78, 22], 14, muted, "left", "regular")
  label(g, stamp(s.duration), [x + width - 78, y + amp + 16, 78, 22], 14, muted, "right", "regular")
}

export const instruments = { spectrum, halo, oscilloscope, frequency, minimalWave }
