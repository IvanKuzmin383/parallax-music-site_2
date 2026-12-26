"use client"

import { memo, useEffect, useMemo, useRef, useState } from "react"
import { buildWaveformPeaks } from "@/lib/tools-slowed-reverb-dsp"
import { mixDuration, playMix, type LiveMix } from "@/lib/public-tools/stem-engine"
import type { Mix } from "@/lib/public-tools/stem-session"
import css from "./stem-mixer.module.css"

export function timecode(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0")
}
export function decibels(amplitude: number) {
  return amplitude < .00001 ? "−∞" : (20 * Math.log10(amplitude)).toFixed(1)
}

export function useTransport(mix: Mix, report: (message: string) => void) {
  const audio = useRef<AudioContext | null>(null)
  const live = useRef<LiveMix | null>(null)
  const generation = useRef(0)
  const ticker = useRef(0)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [processed, setProcessed] = useState(true)
  const [match, setMatch] = useState(false)
  const duration = mixDuration(mix.tracks)
  const latest = useRef({ mix, processed, match, duration })
  useEffect(() => {
    latest.current = { mix, processed, match, duration }
    live.current?.update(mix.tracks, mix.master, processed, match)
    setPosition((previous) => Math.min(previous, duration))
  }, [mix, processed, match, duration])
  function disconnect() {
    generation.current++
    cancelAnimationFrame(ticker.current)
    live.current?.stop()
    live.current = null
  }
  useEffect(() => () => {
    disconnect()
    void audio.current?.close()
    audio.current = null
  }, [])

  function pause(at?: number) {
    disconnect()
    setPlaying(false)
    if (at !== undefined) setPosition(at)
  }
  async function start(at: number) {
    disconnect()
    const token = generation.current
    try {
      const ctx = audio.current ??= new AudioContext()
      await ctx.resume()
      if (token !== generation.current) return
      const { mix: current, processed: mode, match: align, duration: end } = latest.current
      const from = at >= end ? 0 : at
      live.current = playMix(ctx, current.tracks, current.master, from, mode, align)
      const origin = ctx.currentTime + .014 - from
      setPlaying(true)
      setPosition(from)
      let then = 0
      function tick(now: number) {
        if (token !== generation.current) return
        const elapsed = Math.max(from, ctx.currentTime - origin)
        if (elapsed >= latest.current.duration) return pause(0)
        if (now - then > 50) { setPosition(elapsed); then = now }
        ticker.current = requestAnimationFrame(tick)
      }
      ticker.current = requestAnimationFrame(tick)
    } catch {
      if (token !== generation.current) return
      pause()
      report("Не удалось запустить звук. Разрешите воспроизведение в браузере или попробуйте другой файл.")
    }
  }
  function seek(at: number) {
    if (playing && at < duration) void start(at)
    else pause(at)
  }
  function toggle() {
    if (playing) pause()
    else void start(position)
  }
  return { live, position, duration, processed, setProcessed, match, setMatch, playing, pause, toggle, seek }
}

export const Peaks = memo(function Peaks({ audio }: { audio: AudioBuffer }) {
  const path = useMemo(() => {
    const peaks = buildWaveformPeaks(audio, 224)
    if (audio.numberOfChannels === 2) {
      // Include a stem with a silent left channel.
      const right = audio.getChannelData(1)
      const stride = Math.max(1, Math.floor(right.length / peaks.length))
      for (let i = 0; i < right.length; i++) {
        const bin = Math.min(peaks.length - 1, Math.floor(i / stride))
        peaks[bin] = Math.max(peaks[bin], Math.min(1, Math.abs(right[i])))
      }
    }
    return peaks.map((value, i) => {
      const v = Math.max(.45, value * 24)
      return "M" + (i * 3 + 1) + " " + (25 - v).toFixed(1) + "v" + (2 * v).toFixed(1)
    }).join("")
  }, [audio])
  return <svg viewBox="0 0 672 50" preserveAspectRatio="none" aria-hidden>
    <path d={path} stroke="currentColor" strokeWidth="2" />
  </svg>
})

export const Spectrum = memo(function Spectrum({ live, playing }: {
  live: { current: LiveMix | null }
  playing: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const status = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const draw = canvas.current?.getContext("2d")
    if (!draw || !status.current) return
    const { width, height } = draw.canvas
    draw.clearRect(0, 0, width, height)
    if (!playing) { status.current.textContent = "Спектр появится при воспроизведении"; return }
    const colors = draw.createLinearGradient(0, height, 0, 0)
    colors.addColorStop(0, "#cc0738")
    colors.addColorStop(.7, "#ff886e")
    colors.addColorStop(1, "#ffe7b5")
    draw.fillStyle = colors
    let frame = 0, last = 0, readout = 0
    let freq = new Uint8Array(0), signal = new Float32Array(0)
    function paint(now: number) {
      const graph = live.current
      frame = requestAnimationFrame(paint)
      if (!draw || !graph || !status.current) return
      if (now - last < 40) return
      last = now
      const node = graph.analyser
      if (freq.length !== node.frequencyBinCount) {
        freq = new Uint8Array(node.frequencyBinCount)
        signal = new Float32Array(node.fftSize)
      }
      node.getByteFrequencyData(freq)
      draw.clearRect(0, 0, width, height)
      const bin = (i: number) => Math.floor(35 * Math.pow(550, i / 64) * node.fftSize / node.context.sampleRate)
      for (let i = 0; i < 64; i++) {
        let v = 0
        for (let j = bin(i); j < Math.min(freq.length, Math.max(bin(i) + 1, bin(i + 1))); j++) v = Math.max(v, freq[j])
        draw.fillRect(i * width / 64, height, width / 64 - 2, -v / 255 * height)
      }
      if (now - readout > 140) {
        readout = now
        node.getFloatTimeDomainData(signal)
        let peak = 0
        for (const point of signal) peak = Math.max(peak, Math.abs(point))
        status.current.textContent = "Пик " + decibels(peak) + " дБ · Лимитер " + graph.reduction().toFixed(1) + " дБ"
      }
    }
    frame = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(frame)
  }, [playing, live])
  return <div className={css.meter}>
    <canvas ref={canvas} width={640} height={108} aria-label="Спектр микса от низких частот к высоким" />
    <span ref={status} />
  </div>
})
