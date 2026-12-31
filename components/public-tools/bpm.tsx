"use client"

import Link from "next/link"
import { useRef, useState } from "react"
import { detectTempo, parseTempo } from "@/lib/public-tools/tempo"
import { checkDuration } from "@/lib/public-tools/audio-editor-duration"
import { TempoInput } from "./controls"

export default function Bpm() {
  const [audio, setAudio] = useState<AudioBuffer>()
  const [start, setStart] = useState("0")
  const [end, setEnd] = useState("")
  const [name, setName] = useState("")
  const [raw, setRaw] = useState("")
  const [analysis, setAnalysis] = useState<ReturnType<typeof detectTempo>>()
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const request = useRef(0)
  const bpm = parseTempo(raw)

  function measure(decoded: AudioBuffer, from: string, to: string) {
    const a = Number(from.replace(",", "."))
    const b = Number(to.replace(",", "."))
    if (!from.trim() || !to.trim() || !Number.isFinite(a + b) || a < 0 || b > decoded.duration || b - a < 5 || b - a > 120) {
      setError("Выберите от 5 до 120 секунд внутри записи.")
      return
    }
    const result = detectTempo(decoded, a, b)
    setAnalysis(result)
    setRaw(result ? String(result.bpm) : "")
    setError(result ? "" : "Не удалось выделить устойчивый ритм. Выберите другой фрагмент или настучите темп.")
  }

  async function load(file: File) {
    const id = ++request.current
    setAudio(undefined)
    setAnalysis(undefined)
    setName(file.name)
    setRaw("")
    setError("")
    setLoading(true)
    try {
      if (!file.size || file.size > 80 * 1024 ** 2) throw new RangeError("Выберите непустой файл до 80 МБ.")
      await checkDuration(file, 20)
      if (id !== request.current) return
      const context = new OfflineAudioContext(1, 1, 16000)
      const decoded = await context.decodeAudioData(await file.arrayBuffer())
      if (id !== request.current) return
      if (decoded.duration < 5 || decoded.duration > 1200) throw new RangeError("Выберите трек от 5 секунд до 20 минут.")
      const duration = Math.floor(decoded.duration)
      const from = String(Math.max(0, Math.floor((duration - 60) / 2)))
      const to = String(Math.min(duration, Number(from) + 60))
      setStart(from)
      setEnd(to)
      setAudio(decoded)
      measure(decoded, from, to)
    } catch (e) {
      if (id === request.current) setError(e instanceof RangeError ? e.message : "Браузер не смог прочитать запись. Попробуйте WAV или MP3.")
    } finally {
      if (id === request.current) setLoading(false)
    }
  }

  function editSegment() {
    setAnalysis(undefined)
    setRaw("")
    setError("")
  }
  return <div className="pm-grid">
    <section className="pm-box pm-stack">
      <h2>Определить по файлу</h2>
      <label className="pm-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files[0]) void load(e.dataTransfer.files[0])
      }}>
        <strong>{name ? "Заменить трек" : "Перетащите трек или выберите файл"}</strong>
        {name && <span className="pm-note break-all">{name}</span>}
        <span className="pm-note">WAV, MP3 и другие форматы браузера. До 80 МБ и 20 минут.</span>
        <input type="file" className="sr-only" accept="audio/*" aria-label="Выбрать трек для анализа" onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void load(file)
        }} />
      </label>
      {loading && <p role="status">Анализируем ритм…</p>}
      {audio && <>
        <p className="pm-note">Длительность {audio.duration.toFixed(1)} с. Выберите фрагмент от 5 до 120 секунд с ровным ритмом.</p>
        <div className="pm-grid">
          <label className="pm-field">Начало, с<input inputMode="decimal" value={start} onChange={(e) => { setStart(e.target.value); editSegment() }} /></label>
          <label className="pm-field">Конец, с<input inputMode="decimal" value={end} onChange={(e) => { setEnd(e.target.value); editSegment() }} /></label>
        </div>
        <button type="button" className="pm-btn" onClick={() => measure(audio, start, end)}>Измерить на фрагменте</button>
      </>}
      {error && <p role="alert" className="pm-error">{error}</p>}
    </section>
    <section className="pm-box pm-stack">
      <h2>{audio ? "Темп трека" : "Настучать вручную"}</h2>
      <div aria-live="polite">
        {analysis ? <>
          <p className="pm-number">{analysis.bpm} BPM</p>
          <p className="pm-note">Уверенность в ритме {analysis.confidence}. Проверьте пульс на слух, особенно при живых ударных.</p>
        </> : <p className="pm-note">Загрузите файл или несколько раз нажмите кнопку в такт музыке.</p>}
      </div>
      <TempoInput key={name + "-" + String(analysis?.bpm)} value={raw} onChange={setRaw} />
      {bpm && <div className="pm-actions">
        <Link className="pm-btn" href={"/tools/delay-reverb?bpm=" + bpm}>Рассчитать эффекты</Link>
        <Link className="pm-btn" href={"/tools/trim-audio?bpm=" + bpm}>Обрезать по тактам</Link>
      </div>}
      {bpm && <p className="pm-note">Передадим только темп {bpm} BPM. Файл останется у вас.</p>}
    </section>
  </div>
}
