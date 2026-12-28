import type { AudioFrame } from "./analysis"

export const originalModes = {
  ring: "Кольцо",
  bars: "Полосы",
  mirror: "Зеркало",
  wave: "Волна",
  pulse: "Пульс",
  vinyl: "Винил",
  dust: "Частицы",
  neon: "Неон",
  player: "Плеер",
  still: "Статика",
  blur: "Размытие",
}
export const studioModes = {
  "studio:spectrum": "Spectrum",
  "studio:halo": "Halo",
  "studio:pulseRing": "Pulse Ring",
  "studio:oscilloscope": "Oscilloscope",
  "studio:frequency": "Frequency",
  "studio:minimalWave": "Minimal Wave",
  "studio:splitScreen": "Split Screen",
  "studio:analog": "Analog",
  "studio:gradient": "Gradient",
  "studio:typography": "Typography",
  "studio:radio": "Radio",
}
export const visualModes = { ...originalModes, ...studioModes }
export type VisualMode = keyof typeof visualModes
export const visualSizes = [
  ["1:1", 1080, 1080],
  ["9:16", 720, 1280],
  ["16:9", 1280, 720],
  ["4:5", 864, 1080],
] as const
export type Ratio = (typeof visualSizes)[number][0]

export function dimensions(ratio: Ratio, fullHD: boolean) {
  const [, w, h] = visualSizes.find(([key]) => key === ratio)!
  const scale = fullHD ? 1080 / Math.min(w, h) : 1
  return { width: Math.round(w * scale), height: Math.round(h * scale) }
}

export const colors = ["#ff557a", "#ffae50", "#c5ef68", "#4bedd4", "#70baff", "#bf8bff", "#ffffff"]
export const fonts = {
  auto: "По шаблону",
  manrope: "Manrope",
  raleway: "Raleway",
  georgia: "Georgia",
  arial: "Arial",
  mono: "Courier New",
}
export const weights = {
  auto: "По шаблону",
  regular: "Обычный",
  bold: "Жирный",
  italic: "Курсив",
  boldItalic: "Жирный курсив",
}
export type Role = "title" | "artist"
export const roles: Role[] = ["title", "artist"]
export type Point = { x: number; y: number }
export type LabelBox = Point & { width: number; height: number; color: string }
export type LabelBoxes = Partial<Record<Role, LabelBox>>
export type LabelStyle = {
  font: keyof typeof fonts
  style: keyof typeof weights
  scale: number
  color: string
  visible: boolean
}
export const defaultStyle: LabelStyle = { font: "auto", style: "auto", scale: 1, color: "", visible: true }
export type Captions = Record<Role, LabelStyle & { position?: Point }>
export type RenderSettings = {
  mode: VisualMode
  ratio: Ratio
  fullHD: boolean
  title: string
  artist: string
  timer: boolean
  color: string
  gain: number
  focus: number
  circleFit: "fit" | "crop"
  start: number
  length: number
  captions: Captions
}
export type LabelScene = {
  ctx: CanvasRenderingContext2D
  w: number
  h: number
  title: string
  artist: string
  titleVisible: boolean
  artistVisible: boolean
  captions: Captions
  labels: LabelBoxes
  foreground: (() => void)[]
}
export type Scene = LabelScene & {
  audio: AudioFrame
  cover: HTMLCanvasElement
  originalCover: HTMLCanvasElement
  circleFit: "fit" | "crop"
  accent: string
  frame: number
  t: number
  duration: number
  timer: boolean
}
