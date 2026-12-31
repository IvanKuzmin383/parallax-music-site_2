import { clipLevels, type ClipAnalysis, type ClipScene } from "./clip-analysis"

export const worlds = ["Затмение", "Закат", "Орбита", "Портал"]
export const palettes = [
  { title: "Ультрафиолет", space: "#090722", base: "#7725ff", hot: "#ff55ac", ice: "#80ecff" },
  { title: "Северное сияние", space: "#020d1e", base: "#286bff", hot: "#44ebcc", ice: "#d7f4ff" },
  { title: "Пылающий горизонт", space: "#190621", base: "#940854", hot: "#ff5638", ice: "#ffe397" },
]

export type ClipDesign = {
  title: string
  artist: string
  palette: number
  start: number
  length: number
}

type Ctx = CanvasRenderingContext2D
type Colors = typeof palettes[number]
const circle = Math.PI * 2
const { sin, cos } = Math

// Повторяемые координаты нужны, чтобы экспорт совпадал с предпросмотром.
const stars = Array.from({ length: 270 }, (_, i) => ({
  x: (i * 0.61803399) % 1,
  y: (i * 0.72449196) % 1,
  size: 0.6 + (i % 7) * 0.22,
}))

function disk(c: Ctx, x: number, y: number, r: number, color: string | CanvasGradient) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, r, 0, circle)
  c.fill()
}

function halo(c: Ctx, x: number, y: number, r: number, color: string) {
  const gradient = c.createRadialGradient(x, y, 0, x, y, r)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, color.slice(0, 7) + "00")
  disk(c, x, y, r, gradient)
}

function eclipse(c: Ctx, p: Colors, t: number, bass: number) {
  const r = 147 + bass * 23
  c.rotate(-0.4 + sin(t * 0.27) * 0.12)
  const aura = c.createRadialGradient(0, 0, r - 1, 0, 0, 360)
  aura.addColorStop(0, "#ffffff")
  aura.addColorStop(0.035, p.ice)
  aura.addColorStop(0.21, p.hot + "94")
  aura.addColorStop(1, p.base + "00")
  disk(c, 0, 0, 360, aura)
  const night = c.createRadialGradient(-r * 0.31, r * 0.26, 0, 0, 0, r)
  night.addColorStop(0, "#01000a")
  night.addColorStop(0.83, p.space)
  night.addColorStop(1, p.base)
  disk(c, 0, 0, r, night)
  for (let k = 0; k < 10; k++) {
    const radius = r * 1.53 + k * 12
    c.lineWidth = k === 4 ? 1.8 : 0.85
    c.strokeStyle = k === 4 ? p.ice : p.hot + "88"
    c.beginPath()
    c.ellipse(0, 0, radius, radius * 0.21, 0, -0.8, Math.PI + 0.8)
    c.stroke()
    for (let i = 0; i < 13; i++) {
      const angle = i * 2.4 + t * (0.25 + 0.022 * k)
      const x = radius * cos(angle)
      const y = radius * 0.21 * sin(angle)
      if (y >= 0 || Math.abs(x) > r) disk(c, x, y, i === 1 ? 3.2 : 1.2, "#fff")
    }
  }
  const theta = t * 0.5 - 1.2
  halo(c, r * cos(theta), r * sin(theta), 84, p.ice)
}

function sunset(c: Ctx, p: Colors, t: number, bass: number) {
  const sun = c.createLinearGradient(0, -180, 0, 115)
  sun.addColorStop(0, p.ice)
  sun.addColorStop(0.5, p.hot)
  sun.addColorStop(1, p.base)
  halo(c, 0, -20, 380, p.hot + "aa")
  disk(c, 0, -25, 137 + 24 * bass, sun)
  c.fillStyle = p.space + "96"
  for (let k = 0; k < 8; k++) c.fillRect(-168, -16 + k * 19, 336, 1 + k)
  for (let layer = 0; layer < 5; layer++) {
    const depth = 1 - layer * 0.18
    const fog = c.createLinearGradient(0, -50, 0, 180)
    fog.addColorStop(0, p.base)
    fog.addColorStop(depth, p.space)
    fog.addColorStop(1, p.space)
    c.beginPath()
    c.moveTo(-700, 200)
    for (let x = -700; x <= 700; x += 6) {
      const u = x * 0.012 + layer * 2.8 + (0.25 + layer * 0.12) * t
      const ridge = 50 * sin(u) + 21 * sin(2.4 * u) + 8 * sin(5.6 * u) + 4 * sin(13 * u)
      const y = 44 + 24 * layer + ridge - Math.min(115, 0.31 * Math.abs(x))
      c.lineTo(x, y)
    }
    c.lineTo(700, 200)
    c.fillStyle = fog
    c.fill()
    c.lineWidth = 1 + bass * 1.4
    c.strokeStyle = layer < 2 ? p.hot : p.ice + "72"
    c.stroke()
  }
  c.fillStyle = p.space
  c.fillRect(-700, 167, 1400, 650)
  c.strokeStyle = p.base
  c.lineWidth = 1.25
  c.beginPath()
  for (let i = -26; i <= 26; i++) {
    c.moveTo(20 * i, 166)
    c.lineTo(235 * i, 790)
  }
  for (let i = 0; i < 19; i++) {
    const y = 167 + 625 * (((i + t * 2) % 19) / 19) ** 3
    c.moveTo(-700, y)
    c.lineTo(700, y)
  }
  c.stroke()
  halo(c, 0, 110, 150, p.hot + "84")
}

function orbit(c: Ctx, p: Colors, t: number, bass: number) {
  c.rotate(t * 0.2)
  c.globalCompositeOperation = "lighter"
  halo(c, 0, 0, 170 + bass * 100, p.hot + "aa")
  halo(c, 0, 0, 50, p.ice)
  // Три искривлённых кольца с перспективой и глубиной.
  const tilt = 0.7 * sin(t * 0.36)
  for (let k = 0; k < 3; k++) {
    c.rotate(circle / 3)
    const color = [p.ice, p.hot, p.base][k]
    for (let i = 0; i < 320; i++) {
      const a = circle * i / 320 + t * 0.18
      const r = 166 + (48 + bass * 31) * cos(3 * a + t)
      const z = 93 * sin(3 * a + t)
      const depth = 530 / (530 - z * cos(tilt) - r * sin(a) * sin(tilt))
      const x = depth * r * cos(a)
      const y = depth * (r * sin(a) * cos(tilt) - z * sin(tilt))
      c.globalAlpha = Math.min(0.92, depth * 0.6)
      disk(c, x, y, (i % 11 === 0 ? 3.3 : 1.6) * depth, color)
      if (i % 11 === 0) disk(c, x, y, 12 * depth, color + "20")
    }
  }
}

function portal(c: Ctx, p: Colors, t: number, bass: number) {
  halo(c, 0, 0, 140, p.ice)
  c.globalCompositeOperation = "lighter"
  for (let i = 0; i < 32; i++) {
    const z = ((i + t * 3.1) % 32) / 32
    const r = (36 + 970 * z ** 3.6) * (1 + bass * 0.09)
    const start = 2.8 * z * sin(t * 0.47) + t * 0.33
    c.beginPath()
    for (let j = 0; j < 6; j++) {
      const a = start + circle * j / 6
      c.lineTo(r * cos(a), r * sin(a))
    }
    c.closePath()
    c.strokeStyle = [p.hot, p.base, p.ice][i % 3]
    c.globalAlpha = 0.09 * sin(z * Math.PI)
    c.lineWidth = 8 + z * 17
    c.stroke()
    c.globalAlpha *= 8
    c.lineWidth = 0.6 + z * 2.7
    c.stroke()
  }
}

const drawWorld = [eclipse, sunset, orbit, portal]

export function drawClip(
  canvas: HTMLCanvasElement,
  design: ClipDesign,
  analysis: ClipAnalysis | undefined,
  scenes: ClipScene[],
  seconds: number,
) {
  const c = canvas.getContext("2d", { alpha: false })
  if (!c) throw new Error("Браузер не смог открыть холст для видео.")
  const { width: w, height: h } = canvas
  const scene = scenes.find(s => seconds < s.end) ?? scenes[scenes.length - 1]
  const t = design.start + seconds
  const p = palettes[design.palette]
  const { energy, pulse } = analysis ? clipLevels(analysis, t) : { energy: 0.62, pulse: 0.4 }
  const bass = 0.62 * energy + 0.38 * pulse
  const text = Boolean(design.artist || design.title)
  c.fillStyle = p.space
  c.fillRect(0, 0, w, h)
  c.save()
  c.translate(w * 0.5, h * (text ? 0.422 : 0.5))
  halo(c, 0, -65, 570 + 100 * bass, p.base + "a8")
  for (const { x, y, size } of stars) {
    c.globalAlpha = 0.54 + 0.35 * sin(100 * y + t * size)
    disk(c, ((x + t * 0.004 * size) % 1 - 0.5) * w, (y - 0.43) * h, size * (1 + pulse * 0.4), "#fff")
  }
  c.globalAlpha = 1
  drawWorld[scene?.visual ?? 0](c, p, t, bass)
  c.restore()

  if (scene) {
    const fade = Math.min(scene.start > 0 ? seconds - scene.start : 1, scene.end < design.length ? scene.end - seconds : 1)
    if (fade < 0.21) {
      c.globalAlpha = Math.min(1, 1 - fade / 0.21)
      c.fillStyle = p.space
      c.fillRect(0, 0, w, h)
      c.globalAlpha = 1
    }
  }
  if (!text) return
  const shade = c.createLinearGradient(0, h * 0.58, 0, h)
  shade.addColorStop(0, p.space + "00")
  shade.addColorStop(1, p.space)
  c.fillStyle = shade
  c.fillRect(0, h * 0.58, w, h * 0.42)
  c.textAlign = "center"
  c.fillStyle = "#fff"
  c.font = "700 50px Arial, sans-serif"
  c.fillText(design.title, w / 2, h * 0.88 - (design.artist ? 27 : 0), w * 0.86)
  c.fillStyle = p.ice
  c.font = "600 26px Arial, sans-serif"
  c.fillText(design.artist, w / 2, h * 0.88 + 19, w * 0.86)
}
