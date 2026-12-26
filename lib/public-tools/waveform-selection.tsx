"use client"

import { useMemo, useRef, type PointerEvent } from "react"
import { buildWaveformPeaks } from "../tools-slowed-reverb-dsp"

type Grip = { kind: "start" | "end" | "move"; at: number; left: number; right: number }

export function WaveformSelection({ audio, duration, start, end, position, select }: {
  audio: AudioBuffer
  duration: number
  start: number
  end: number
  position: number
  select: (start: number, end: number) => void
}) {
  const grip = useRef<Grip | null>(null)
  const left = Math.max(0, Math.min(start, duration - 0.01))
  const right = Math.min(duration, Math.max(left + 0.01, end))
  const path = useMemo(() => buildWaveformPeaks(audio, 320).map((peak, i) => {
    const height = Math.max(1, Math.round(peak * 48))
    return "M" + (i * 3 + 1) + " " + (50 - height) + "v" + (height * 2)
  }).join(" "), [audio])

  function drag(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || (e.type !== "pointerdown" && !grip.current)) return
    const box = e.currentTarget.getBoundingClientRect()
    const at = Math.min(duration, Math.max(0, (e.clientX - box.left) * duration / box.width))
    if (e.type === "pointerdown") {
      e.currentTarget.setPointerCapture(e.pointerId)
      const inset = duration * 18 / box.width
      const move = at > left + inset && at < right - inset && (left > 0 || right < duration)
      grip.current = { kind: move ? "move" : at < (left + right) / 2 ? "start" : "end", at, left, right }
    }
    const g = grip.current
    if (!g) return
    if (g.kind === "move") {
      const offset = Math.max(-g.left, Math.min(duration - g.right, at - g.at))
      select(g.left + offset, g.right + offset)
    } else if (g.kind === "start") {
      select(Math.min(g.right - 0.01, at), g.right)
    } else {
      select(g.left, Math.max(g.left + 0.01, at))
    }
  }

  return (
    <div className="relative h-32 w-full cursor-ew-resize touch-none select-none overflow-hidden rounded-xl bg-black/40"
      aria-hidden onPointerDown={drag} onPointerMove={drag} onLostPointerCapture={() => { grip.current = null }}>
      <svg viewBox="0 0 960 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <path d={path} stroke="currentColor" strokeWidth="2" opacity=".8" />
      </svg>
      <div className="absolute inset-y-0 border-x-[3px] border-[#ff627c] bg-[#ff3155]/20"
        style={{ left: (100 * left / duration) + "%", right: (100 - 100 * right / duration) + "%",
          boxShadow: "0 0 0 100vw rgba(0,0,0,.58)" }}>
        <div className="absolute top-1/2 -left-0.5 h-10 w-2 -translate-y-1/2 rounded-r bg-[#ff627c]" />
        <div className="absolute top-1/2 -right-0.5 h-10 w-2 -translate-y-1/2 rounded-l bg-[#ff627c]" />
        {position > 0 && <div className="absolute inset-y-0 w-0.5 bg-white" style={{ left: 100 * position + "%" }} />}
      </div>
    </div>
  )
}
