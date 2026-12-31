import { z } from "zod"
import { fonts, weights, visualModes, visualSizes, type RenderSettings } from "./types"
export type { RenderSettings } from "./types"

function keys<T extends object>(obj: T) {
  type Key = Extract<keyof T, string>
  return Object.keys(obj) as [Key, ...Key[]]
}
const hex = z.string().regex(/^#[0-9a-f]{6}$/i)
const unit = z.number().min(0).max(1)
const label = z
  .object({
    font: z.enum(keys(fonts)),
    style: z.enum(keys(weights)),
    scale: z
      .number()
      .min(0.5)
      .max(1.6)
      .refine((n) => Math.abs(n * 20 - Math.round(n * 20)) < 1e-6),
    color: z.union([hex, z.literal("")]),
    visible: z.boolean(),
    position: z.object({ x: unit, y: unit }).strict().optional(),
  })
  .strict()
const text = z.string().regex(/^[^\u0000-\u001f]*$/)
const settings = z
  .object({
    mode: z.enum(keys(visualModes)),
    ratio: z.enum(visualSizes.map(([id]) => id) as [RenderSettings["ratio"], ...RenderSettings["ratio"][]]),
    fullHD: z.boolean(),
    title: text.max(70),
    artist: text.max(60),
    color: hex,
    gain: z.number().min(0.25).max(2),
    focus: unit,
    timer: z.boolean(),
    circleFit: z.enum(["fit", "crop"]),
    start: z.number().min(0).max(599),
    length: z.number().min(1).max(600),
    captions: z.object({ title: label, artist: label }).strict(),
  })
  .strict()
  .refine((v) => v.start + v.length <= 600.000001)

export function parseRenderSettings(value: unknown): RenderSettings {
  const result = settings.safeParse(value)
  if (!result.success) throw new Error("Проверьте настройки видео и границы фрагмента.")
  return result.data
}
