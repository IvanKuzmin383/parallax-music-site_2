"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { parseTempo, tempoFromTaps, validTempo } from "@/lib/public-tools/tempo"

export function TempoInput({ value, onChange }: { value: string; onChange: (raw: string) => void }) {
  const taps = useRef<number[]>([])
  const [message, setMessage] = useState("")
  const bpm = parseTempo(value)
  function change(raw: string) {
    taps.current = []
    setMessage("")
    onChange(raw)
  }
  function tap() {
    const now = performance.now()
    const gaps = taps.current
    if (gaps.length && now - gaps[gaps.length - 1] > 3050) gaps.length = 0
    gaps.push(now)
    if (gaps.length > 10) gaps.shift()
    const tempo = tempoFromTaps(gaps)
    if (tempo) onChange(String(tempo))
    setMessage(gaps.length === 1 ? "Нажмите ещё раз в ритм" : tempo ? "По ударам • " + tempo + " BPM" : "Темп вне диапазона")
  }
  return <div className="pm-stack">
    <div className="pm-actions" style={{ alignItems: "end" }}>
      <label className="pm-field" style={{ width: "7rem" }}>Темп, BPM
        <input inputMode="decimal" placeholder="120" value={value} onChange={(e) => change(e.target.value)} />
      </label>
      {[0.5, 2].map((factor) => <button key={factor} type="button" className="pm-btn"
        disabled={!bpm || !validTempo(bpm * factor)} onClick={() => bpm && change(String(+(bpm * factor).toFixed(3)))}>
        {factor === 2 ? "× 2" : "÷ 2"}
      </button>)}
      <button type="button" onClick={tap} className="pm-btn pm-primary">Настучать темп</button>
    </div>
    <p role="status" className={value && !bpm ? "pm-error" : "pm-note"}>
      {message || (value && !bpm ? "Укажите от 20 до 400 BPM, до трёх знаков после запятой." : "Можно нажимать пробел, когда кнопка в фокусе. После паузы в 3 секунды отсчёт начнётся заново.")}
    </p>
  </div>
}

export function CopyButton({ value, children, label, className = "pm-btn" }: {
  value: string; children: ReactNode; label?: string; className?: string
}) {
  const [state, setState] = useState<{ value: string; success: boolean }>()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  async function copy() {
    let success = false
    try {
      await navigator.clipboard.writeText(value)
      success = true
    } catch { /* Show the original value for manual copying. */ }
    if (timer.current) clearTimeout(timer.current)
    setState({ value, success })
    timer.current = setTimeout(() => setState(undefined), success ? 1600 : 5000)
  }
  const active = state?.value === value
  return <>
    <button type="button" className={className} disabled={!value.trim()} onClick={copy} aria-label={label} aria-live="polite">
      {active && state.success ? "Скопировано" : children}
    </button>
    {active && !state.success && <span className="pm-error" role="status">Выделите и скопируйте вручную</span>}
  </>
}
