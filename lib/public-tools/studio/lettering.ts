import type { LabelScene, LabelStyle, Role } from "./types"

const families: Record<LabelStyle["font"], string> = {
  auto: "",
  manrope: "Manrope, Arial, sans-serif",
  raleway: "Raleway, Arial, sans-serif",
  georgia: 'Georgia, "Times New Roman", serif',
  arial: "Arial, sans-serif",
  mono: '"Courier New", monospace',
}

export function lettering(s: LabelScene, role: Role, original: string) {
  const { font: family, scale, style, visible } = s.captions[role]
  const parts = original.match(/^(.*?)\b([\d.]+px)\s+(.+)$/)
  if (!parts || (family === "auto" && style === "auto")) return { font: original, scale, visible }
  const italic = style === "italic" || style === "boldItalic"
  const bold = style === "bold" || style === "boldItalic"
  const prefix = style === "auto" ? parts[1] : (italic ? "italic " : "") + (bold ? "800 " : "500 ")
  return { font: prefix + parts[2] + " " + (families[family] || parts[3]), scale, visible }
}

export function placeLabel(
  s: LabelScene,
  role: Role,
  ink: string,
  x: number,
  y: number,
  width: number,
  height: number,
  draw: () => void
) {
  const { position, visible, color } = s.captions[role]
  if (!visible || !s[role] || !width || !height) return
  const centre = (value: number, extent: number, limit: number) => {
    const inset = Math.min(limit / 2, extent / 2 + 2)
    return Math.max(inset, Math.min(limit - inset, value))
  }
  const cx = centre(position ? position.x * s.w : x, width, s.w)
  const cy = centre(position ? position.y * s.h : y, height, s.h)
  s.labels[role] = { x: cx / s.w, y: cy / s.h, width: width / s.w, height: height / s.h, color: color || ink }
  s.foreground.push(() => {
    const c = s.ctx
    c.save()
    c.translate(cx - x, cy - y)
    c.fillStyle = color || ink
    draw()
    c.restore()
  })
}

let ready: Promise<void> | undefined
export function loadVisualizerFonts(base = "/visualizer/fonts/") {
  return (ready ??= (async () => {
    await Promise.all(
      ["Manrope", "Raleway"].flatMap((family) =>
        [500, 800].flatMap((weight) =>
          (family === "Manrope" ? ["normal"] : ["normal", "italic"]).flatMap((style) =>
            ["cyrillic", "latin"].map(async (script) => {
              const ref = base + [family.toLowerCase(), script, weight, style].join("-") + ".woff2"
              const face = new FontFace(family, "url(" + ref + ")", {
                style,
                weight: String(weight),
                unicodeRange: script === "cyrillic" ? "U+0400-04FF" : "U+0000-00FF,U+2000-206F",
              })
              document.fonts.add(await face.load())
            })
          )
        )
      )
    )
    await document.fonts.ready
  })().catch((error) => {
    ready = undefined
    throw error
  }))
}
