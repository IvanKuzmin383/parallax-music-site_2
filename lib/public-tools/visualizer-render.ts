import type { VisualizerFrame } from "./visualizer-audio"
import type { AudioFrame } from "./studio/analysis"
import { lettering, placeLabel } from "./studio/lettering"
import { instruments } from "./studio/instruments"
import { studioLayouts } from "./studio/studio-layouts"
import { pulseRing } from "./studio/pulse-ring"
import type { LabelScene, LabelBoxes, RenderSettings, Role, VisualMode } from "./studio/types"

export { visualModes, visualSizes, type VisualMode } from "./studio/types"
export type Picture = { image: HTMLCanvasElement; accent: string; name: string }
type Context = CanvasRenderingContext2D
export type VisualDesign = RenderSettings & { cover?: Picture; logo?: Picture }
const scenes = { ...instruments, pulseRing, ...studioLayouts }

function layer(w: number, h: number) {
  const surface = document.createElement("canvas")
  surface.width = w
  surface.height = h
  return surface.getContext("2d")!
}

const tau = Math.PI * 2
function circle(ctx: Context, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, tau)
}

export function minuteMark(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0")
}

// A compact palette sampled from the photo. Ignore transparent padding and
// favour recurrent saturated tones over isolated highlights.
function accentFromImage(image: HTMLCanvasElement) {
  const c = layer(32, 32)
  c.drawImage(image, 0, 0, 32, 32)
  const { data } = c.getImageData(0, 0, 32, 32)
  const bins = new Map<number, number[]>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const r = data[i], g = data[i + 1], b = data[i + 2]
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)
    const bin = bins.get(key) ?? [0, 0, 0, 0]
    bin[0] += r
    bin[1] += g
    bin[2] += b
    bin[3]++
    bins.set(key, bin)
  }
  let best = 0, result = "#ff557a"
  for (const [r, g, b, count] of bins.values()) {
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b)
    const score = (hi - lo) / Math.sqrt(count)
    if (score <= best || hi < 30 * count) continue
    best = score
    result = "#" + [r, g, b].map(v => Math.round(54 + 201 * (v - lo) / (hi - lo)).toString(16).padStart(2, "0")).join("")
  }
  return result
}

export async function readPicture(file: File, maxSide: number): Promise<Picture> {
  if (!file.size || file.size > 20 * 1024 ** 2 || !/\.(jpe?g|png|webp)$/i.test(file.name)) {
    throw new Error("Выберите JPG, PNG или WebP до 20 МБ.")
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode().catch(() => { throw new Error("Не удалось прочитать изображение. Попробуйте другое фото.") })
    const { naturalWidth: w, naturalHeight: h } = image
    if (!w || !h || w * h > 50_000_000) throw new Error("Выберите изображение до 50 мегапикселей.")
    const k = Math.min(1, maxSide / Math.max(w, h))
    const ctx = layer(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)))
    ctx.drawImage(image, 0, 0, ctx.canvas.width, ctx.canvas.height)
    return { name: file.name, image: ctx.canvas, accent: accentFromImage(ctx.canvas) }
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Original procedural artwork for the empty editor and projects without a photo.
let artwork: HTMLCanvasElement | undefined
function sunset() {
  if (artwork) return artwork
  const c = layer(900, 900)
  const sky = c.createLinearGradient(0, 0, 0, 900)
  for (const [i, tone] of ["#18112d", "#8d375c", "#ff5945", "#ffb061", "#1a0e2e"].entries()) sky.addColorStop(i / 4, tone)
  c.fillStyle = sky
  c.fillRect(0, 0, 900, 900)
  let seed = 9973
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  c.fillStyle = "#ffede7b8"
  for (let i = 0; i < 520; i++) c.fillRect(rand() * 900, rand() * 450, rand() * 3, 2)
  c.fillStyle = "#ffe6b9"
  circle(c, 450, 385, 176)
  c.fill()
  for (let i = 0; i < 7; i++) {
    c.fillStyle = ["#e75a44", "#b53946", "#8c2443", "#5a1833", "#32122a", "#190e21", "#0b0916"][i]
    c.beginPath()
    c.moveTo(0, 900)
    let noise = 0
    for (let x = 0; x <= 900; x++) {
      noise = noise * .96 + (rand() - .5) * 9
      c.lineTo(x, 512 + 61 * i + noise + 47 * Math.sin(x / 83 + i * 7) + 32 * Math.cos(x / 37 + i * 3) - Math.abs(450 - x) * .4)
    }
    c.lineTo(900, 900)
    c.fill()
  }
  const pixels = c.getImageData(0, 0, 900, 900)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = 24 * (rand() - .5)
    for (let k = 0; k < 3; k++) pixels.data[i + k] += grain
  }
  c.putImageData(pixels, 0, 0)
  return artwork = c.canvas
}

const layers = new WeakMap<HTMLCanvasElement, { focus: number; art: HTMLCanvasElement; backgrounds: Map<string, HTMLCanvasElement> }>()
function prepareCover(d: VisualDesign) {
  const photo = d.cover?.image ?? sunset()
  const cached = layers.get(photo)
  if (cached?.focus === d.focus) return cached
  const edge = Math.min(photo.width, photo.height)
  const crop = layer(840, 840)
  crop.drawImage(photo, (photo.width - edge) * d.focus, (photo.height - edge) * d.focus, edge, edge, 0, 0, 840, 840)
  const entry = { focus: d.focus, art: crop.canvas, backgrounds: new Map<string, HTMLCanvasElement>() }
  layers.set(photo, entry)
  return entry
}

function prepareLayers(d: VisualDesign, w: number, h: number) {
  const { art, backgrounds } = prepareCover(d)
  const key = w + "x" + h
  const cached = backgrounds.get(key)
  if (cached) return { bg: cached, art }
  const bg = layer(w, h)
  bg.fillStyle = "#0a0813"
  bg.fillRect(0, 0, w, h)
  const soft = layer(42, 42)
  soft.drawImage(art, 0, 0, 42, 42)
  const size = Math.max(w, h) * 1.3
  bg.filter = "blur(" + Math.round(size / 21) + "px)"
  bg.drawImage(soft.canvas, (w - size) / 2, (h - size) / 2, size, size)
  bg.filter = "none"
  const shadow = bg.createLinearGradient(0, 0, 0, h)
  shadow.addColorStop(0, "#0b071a96")
  shadow.addColorStop(.52, "#0a061377")
  shadow.addColorStop(1, "#060411f5")
  bg.fillStyle = shadow
  bg.fillRect(0, 0, w, h)
  if (backgrounds.size >= 3) backgrounds.clear()
  backgrounds.set(key, bg.canvas)
  return { bg: bg.canvas, art }
}

function demoFrame(): VisualizerFrame {
  return {
    bands: Float32Array.from({ length: 48 }, (_, i) => .13 + .83 * Math.abs(Math.sin(i * 5 + .4) * Math.cos(i * .21))),
    wave: Float32Array.from({ length: 128 }, (_, i) => Math.sin(i * .46) * Math.cos(i * .135)),
    level: .64, bass: .55,
  }
}

function equalizer(c: Context, mode: VisualMode, f: VisualizerFrame, gain: number, x: number, y: number, width: number, height: number) {
  c.beginPath()
  c.lineCap = "round"
  if (mode === "wave") {
    c.lineWidth = width / 165
    f.wave.forEach((v, i) => c.lineTo(x + i * width / (f.wave.length - 1), y + Math.max(-1, Math.min(1, v * gain)) * height * .54))
  } else {
    const step = width / f.bands.length
    c.lineWidth = step * .58
    f.bands.forEach((v, i) => {
      const px = x + (i + .5) * step
      const length = Math.max(.5, Math.min(1, v * gain) * height)
      const mirror = mode === "mirror"
      c.moveTo(px, mirror ? y + length / 2 : y + height * .42)
      c.lineTo(px, mirror ? y - length / 2 : y + height * .42 - length)
    })
  }
  c.stroke()
}

function ring(c: Context, f: VisualizerFrame, gain: number, radius: number) {
  c.beginPath()
  c.lineCap = "round"
  c.lineWidth = radius * .031
  for (let i = 0; i < 144; i++) {
    const a = i * tau / 144
    const band = Math.min(47, Math.floor(Math.abs(72 - i) * 2 / 3))
    const top = radius * (1.075 + Math.min(1, f.bands[band] * gain) * .38)
    c.moveTo(radius * 1.052 * Math.sin(a), radius * 1.052 * Math.cos(a))
    c.lineTo(top * Math.sin(a), top * Math.cos(a))
  }
  c.stroke()
}

function vinyl(c: Context, r: number, time: number) {
  c.save()
  c.rotate(time * .62)
  const g = c.createLinearGradient(-r, -r, r, r)
  ;["#080615","#40374c","#111017","#363440","#06050d"].forEach((color, i) => g.addColorStop(i / 4, color))
  c.fillStyle = g
  circle(c, 0, 0, r)
  c.fill()
  c.lineWidth = 1.2
  c.strokeStyle = "#ffffff38"
  for (let i = 0; i < 38; i++) {
    circle(c, 0, 0, r * (.44 + .0145 * i))
    c.stroke()
  }
  c.restore()
}

function textLine(scene: LabelScene, role: Role, x: number, y: number, width: number, size: number) {
  const c = scene.ctx, text = scene[role]
  if (!text) return
  const heading = role === "title"
  const style = lettering(scene, role, (heading ? "700 " : "500 ") + size + "px Arial, sans-serif")
  c.textBaseline = "middle"
  c.textAlign = "center"
  const font = (scale: number) => style.font.replace(/[\d.]+px/, size * scale + "px")
  c.font = font(style.scale)
  let m = c.measureText(text)
  if (m.width > width) {
    c.font = font(style.scale * width / m.width)
    m = c.measureText(text)
  }
  const selected = c.font
  placeLabel(scene, role, heading ? "#ffffff" : "#ffffffd9",
    x + (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2,
    y + (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2,
    m.actualBoundingBoxRight + m.actualBoundingBoxLeft, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent, () => {
      c.font = selected
      c.fillText(text, x, y)
    })
}

function watermark(c: Context, d: VisualDesign, w: number, side: number) {
  if (!d.logo) return
  const logo = d.logo.image
  const scale = Math.min(side * .18 / logo.width, side * .084 / logo.height)
  c.drawImage(logo, w - logo.width * scale - .045 * side, .044 * side, logo.width * scale, logo.height * scale)
}

function adjustAudio(f: AudioFrame, sensitivity: number): AudioFrame {
  if (sensitivity === 1) return f
  const scale = (v: number) => Math.min(1, Math.max(-1, v * sensitivity))
  return {
    wave: f.wave.map(scale), spectrum: f.spectrum.map(scale),
    energy: scale(f.energy), hit: scale(f.hit), bass: scale(f.bass), mid: scale(f.mid),
    high: scale(f.high), left: scale(f.left), right: scale(f.right),
  }
}

function studioProgress(c: Context, d: VisualDesign, w: number, h: number, t: number) {
  if (!d.timer) return
  // Keep the built-in clocks and timelines of the original compositions.
  if (["studio:splitScreen", "studio:analog", "studio:minimalWave"].includes(d.mode)
    || (d.mode === "studio:spectrum" && w !== h)) return
  c.save()
  c.fillStyle = "#09071170"
  c.fillRect(0, h - 2, w, 2)
  c.fillStyle = d.color
  c.fillRect(0, h - 2, w * Math.min(1, t / d.length), 2)
  if (d.mode !== "studio:radio") {
    c.font = "500 12px Manrope, Arial, sans-serif"
    const time = minuteMark(t) + " / " + minuteMark(d.length)
    c.fillStyle = "#090711b3"
    c.beginPath()
    c.roundRect(10, h - 30, c.measureText(time).width + 16, 20, 6)
    c.fill()
    c.fillStyle = "#fff"
    c.textAlign = "left"
    c.textBaseline = "middle"
    c.fillText(time, 18, h - 20)
  }
  c.restore()
}

function studioRenderer(c: Context, d: VisualDesign, analysis?: (seconds: number) => AudioFrame) {
  const render = scenes[d.mode.slice(7) as keyof typeof scenes]
  const originalCover = d.cover?.image ?? sunset()
  const { art: cover } = prepareCover(d)
  const factor = Math.min(c.canvas.width, c.canvas.height) / 540
  const w = c.canvas.width / factor, h = c.canvas.height / factor
  const demo = demoFrame()
  const sample: AudioFrame = {
    spectrum: Float32Array.from({ length: 64 }, (_, i) => demo.bands[i % 48]),
    wave: Float32Array.from({ length: 256 }, (_, i) => demo.wave[i % 128]),
    energy: .55, hit: .48, bass: .6, mid: .72, high: .41, left: .63, right: .56,
  }
  return (time: number) => {
    const frame = Math.round(time * 30), t = frame / 30
    const labels: LabelBoxes = {}, foreground: (() => void)[] = []
    const audio = adjustAudio(analysis ? analysis(t) : sample, d.gain)
    c.save()
    try {
      c.setTransform(factor, 0, 0, factor, 0, 0)
      c.beginPath()
      c.save()
      try {
        render({
          ...d, ctx: c, w, h, frame, t, audio, originalCover, cover, labels, foreground,
          titleVisible: !!d.title, artistVisible: !!d.artist, duration: d.length, accent: d.color,
        })
      } finally { c.restore() }
      studioProgress(c, d, w, h, t)
      watermark(c, d, w, 540)
      foreground.forEach(draw => draw())
      return labels
    } finally { c.restore() }
  }
}

// The preview and the worker paint the same frame from the same clock.
export function createVisualizerRenderer(
  canvas: HTMLCanvasElement, design: VisualDesign,
  meter?: (time: number) => VisualizerFrame, studioMeter?: (time: number) => AudioFrame,
): (time: number, start: number) => LabelBoxes {
  const d = { ...design, title: design.captions.title.visible ? design.title.trim() : "",
    artist: design.captions.artist.visible ? design.artist.trim() : "" }
  const c = canvas.getContext("2d", { alpha: false })!
  if (d.mode.startsWith("studio:")) return studioRenderer(c, d, studioMeter)
  const labels: LabelBoxes = {}
  const { width: w, height: h } = canvas
  const side = Math.min(w, h)
  const { mode, color, gain } = d
  const { bg, art } = prepareLayers(d, w, h)
  const radial = mode === "ring" || mode === "neon"
  const linear = mode === "wave" || mode === "mirror" || mode === "bars"
  const disc = mode === "vinyl"
  const wide = w > h
  const demo = demoFrame()
  const height = Math.min(h, w * 1.32)
  const label = !!(d.title || d.artist)
  const cx = w / 2
  const cy = h / 2 - height * ((label ? .075 : 0) + (d.timer ? .026 : 0) + (linear ? .07 : 0))
  const r = Math.min(.38 * side, height * (linear ? .207 : radial ? .226 : .281))
  const span = Math.min(w * .81, 1.22 * side)
  const left = cx - span / 2
  const ink = layer(w, h)
  watermark(ink, d, w, side)
  const scene: LabelScene = { ...d, w, h, ctx: ink, labels, foreground: [], titleVisible: !!d.title, artistVisible: !!d.artist }
  const ty = cy + (linear ? .401 * height : radial ? 1.46 * r + .067 * height : r + .09 * height)
  const textWidth = Math.min(w * .88, side * 1.36)
  const font = side * (wide ? .05 : .047)
  textLine(scene, "title", cx, ty, textWidth, font)
  textLine(scene, "artist", cx, d.title ? ty + font * 1.24 : ty, textWidth, font * .72)
  scene.foreground.forEach(draw => draw())
  const accent = c.createLinearGradient(-r, -r, r, r)
  // Use local coordinates for the radial spectrum and fixed coordinates for bars.
  accent.addColorStop(0, "#fff")
  accent.addColorStop(.58, color)
  accent.addColorStop(1, "#fff")
  const line = c.createLinearGradient(left, 0, left + span, 0)
  line.addColorStop(0, color)
  line.addColorStop(.55, "#fffeff")
  line.addColorStop(1, color)
  const trackerY = h / 2 + height * .432
  const track = mode === "player" ? span * .83 : span
  const titleY = trackerY + .033 * side
  const drawTime = (time: number) => {
    const x = cx - track / 2
    const end = x + track * Math.min(1, Math.max(0, time / d.length))
    c.lineCap = "round"
    c.lineWidth = side * .005
    c.strokeStyle = "#ffffff4d"
    c.beginPath()
    c.moveTo(x, trackerY)
    c.lineTo(x + track, trackerY)
    c.stroke()
    c.strokeStyle = color
    c.beginPath()
    c.moveTo(x, trackerY)
    c.lineTo(end, trackerY)
    c.stroke()
    c.fillStyle = "#fff"
    circle(c, end, trackerY, side * .008)
    c.fill()
    c.font = Math.round(side * .022) + "px monospace"
    c.textAlign = "left"
    c.textBaseline = "middle"
    c.fillText(minuteMark(time), x, titleY)
    c.textAlign = "right"
    c.fillText(minuteMark(d.length), x + track, titleY)
  }
  return (time: number, start: number) => {
    const f = !meter || mode === "still" ? demo : meter(start + time)
    const beat = Math.min(1, f.bass * gain)
    const energy = Math.min(1, f.level * gain)
    c.save()
    if (mode === "blur") {
      const zoom = 1.15 + beat * .11
      c.drawImage(bg, w * (1 - zoom) / 2 + .05 * w * Math.cos(time * .65), h * (1 - zoom) / 2 + .05 * h * Math.sin(time * .65), w * zoom, h * zoom)
    } else c.drawImage(bg, 0, 0)
    if (mode === "dust") {
      c.fillStyle = color
      for (let i = 0; i < 145; i++) {
        const a = i * 2.4 + time * .092
        const distance = ((i * .127 + time * .06) % 1) * Math.max(w, h) * .68
        c.globalAlpha = .3 + .6 * Math.abs(Math.sin(i - time * 2))
        circle(c, cx + Math.cos(a) * distance * (1 + beat * .13), cy + Math.sin(a) * distance, (1.3 + i % 4) * (.54 + beat) * side / 820)
        c.fill()
      }
      c.globalAlpha = 1
    }
    c.save()
    c.translate(cx, cy)
    if (mode === "ring") {
      c.strokeStyle = accent
      ring(c, f, gain, r)
    }
    if (mode === "neon") {
      c.shadowColor = color
      c.shadowBlur = side * .038
      for (let j = 0; j < 3; j++) {
        c.lineWidth = side * (j === 1 ? .006 : .0025)
        c.strokeStyle = j === 1 ? "#ffffff" : color
        c.beginPath()
        for (let i = 0; i <= 192; i++) {
          const a = tau * i / 192
          const v = f.bands[Math.min(47, Math.floor(Math.abs(96 - i) / 2))]
          const dist = r * (1.075 + j * .041 + beat * .085 + .07 * Math.sin(a * 6 + time * 3 + j) * energy + .09 * Math.min(1, v * gain))
          c.lineTo(Math.cos(a) * dist, Math.sin(a) * dist)
        }
        c.closePath()
        c.stroke()
      }
    }
    if (disc) {
      vinyl(c, r, time)
      c.rotate(time * .62)
    }
    const size = disc ? r * .42 : mode === "pulse" ? r * (.93 + beat * .138) : mode === "player" ? .86 * r : r
    c.beginPath()
    if (radial || disc) circle(c, 0, 0, size)
    else c.roundRect(-size, -size, 2 * size, 2 * size, .065 * size)
    c.fillStyle = "#130e19"
    c.shadowBlur = 0
    c.fill()
    c.clip()
    c.drawImage(art, -size, -size, size * 2, size * 2)
    if (disc) {
      c.fillStyle = "#151121"
      circle(c, 0, 0, .04 * r)
      c.fill()
    }
    c.restore()
    if (linear) {
      c.strokeStyle = line
      equalizer(c, mode, f, gain, left, cy + .303 * height, span, .105 * height)
    }
    if (mode === "player") {
      c.fillStyle = color
      c.beginPath()
      for (let i = 0; i < 5; i++) {
        const bar = (.02 + .06 * Math.min(1, gain * f.bands[i * 9])) * side
        c.roundRect(.047 * side + i * .019 * side, side * .111 - bar, .011 * side, bar, side * .005)
      }
      c.fill()
    }
    const moved = d.captions.title.position || d.captions.artist.position
    if (d.timer && moved) drawTime(time)
    c.drawImage(ink.canvas, 0, 0)
    if (d.timer && !moved) drawTime(time)
    c.restore()
    return labels
  }
}
