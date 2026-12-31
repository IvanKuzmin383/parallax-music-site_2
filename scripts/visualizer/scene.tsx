import React, { useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  cancelRender,
  Composition,
  continueRender,
  delayRender,
  getInputProps,
  registerRoot,
  useCurrentFrame,
  useVideoConfig,
} from "remotion"
import { createVisualizerRenderer, readPicture } from "../../lib/public-tools/visualizer-render"
import { createVisualizerMeter } from "../../lib/public-tools/visualizer-audio"
import { createStudioAnalysis } from "../../lib/public-tools/studio/analysis"
import { loadVisualizerFonts } from "../../lib/public-tools/studio/lettering"
import { dimensions, type RenderSettings } from "../../lib/public-tools/studio/types"

type Props = { config: RenderSettings; base: string; cover: boolean; logo: boolean }
async function prepare(canvas: HTMLCanvasElement, { config, base, cover, logo }: Props) {
  async function get(name: string) {
    const response = await fetch(base + name, { cache: "no-store" })
    if (!response.ok) throw new Error("Не удалось открыть материал")
    return response
  }
  async function photo(name: string, side: number) {
    const blob = await (await get(name)).blob()
    return readPicture(new File([blob], name + ".png", { type: "image/png" }), side)
  }
  const [buffer, art, mark] = await Promise.all([
    get("sound.wav")
      .then((r) => r.arrayBuffer())
      .then((raw) => new OfflineAudioContext(2, 1, 44100).decodeAudioData(raw)),
    cover ? photo("cover", 2048) : undefined,
    logo ? photo("logo", 600) : undefined,
    loadVisualizerFonts(base + "fonts/"),
  ])
  const studio = config.mode.startsWith("studio:")
  return createVisualizerRenderer(
    canvas,
    { ...config, cover: art, logo: mark },
    studio ? undefined : createVisualizerMeter(buffer),
    studio ? createStudioAnalysis(buffer, 0, config.length) : undefined
  )
}

function Video({ config, base, cover, logo }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { width, height } = useVideoConfig()
  const frame = useCurrentFrame()
  const [handle] = useState(() => delayRender("Загрузка материалов и шрифтов"))
  const [render, setRender] = useState<Awaited<ReturnType<typeof prepare>>>()
  useEffect(() => {
    let active = true
    prepare(ref.current!, { config, base, cover, logo }).then((draw) => {
      if (active) setRender(() => draw)
    }, (error) => {
      if (active) cancelRender(error)
    })
    return () => {
      active = false
    }
  }, [config, base, cover, logo])
  useLayoutEffect(() => {
    if (!render) return
    render(frame / 30, 0)
    continueRender(handle)
  }, [render, handle, frame])
  return <canvas ref={ref} width={width} height={height} />
}

registerRoot(() => (
  <Composition
    id="Visualizer"
    component={Video}
    fps={30}
    defaultProps={getInputProps() as Props}
    calculateMetadata={({ props }) => ({
      ...dimensions(props.config.ratio, props.config.fullHD),
      durationInFrames: Math.max(1, Math.round(props.config.length * 30)),
    })}
  />
))
