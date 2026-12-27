"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { AudioEditor, fileBase, type AudioSource } from "@/lib/public-tools/audio-editor"
import { WaveformSelection } from "@/lib/public-tools/waveform-selection"
import { trimAudio, type Cut } from "@/lib/public-tools/trim-audio"
import { saveSnippetHandoff } from "@/lib/public-tools/release-handoff"
import { STORY_VIDEO_DURATION_MIN_SEC as minClip, STORY_VIDEO_DURATION_MAX_SEC as maxClip } from "@/lib/story-video-theme"

const round = (seconds: number) => Number(seconds.toFixed(3))

function TrimEditor({ audio, file }: AudioSource) {
  const router = useRouter()
  const duration = round(audio.duration)
  const [values, setValues] = useState({ start: "0", end: String(duration), fadeIn: "0", fadeOut: "0" })
  const [tempo, setTempo] = useState("")
  const bpm = Number(tempo)
  const [loop, setLoop] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const [position, setPosition] = useState(0)
  const [result, setResult] = useState<{ file: File; url: string }>()
  const player = useRef<HTMLAudioElement>(null)
  const cut = {
    start: Number(values.start), end: Number(values.end),
    fadeIn: Number(values.fadeIn), fadeOut: Number(values.fadeOut),
  }
  const length = round(cut.end - cut.start)
  const rangeValid = cut.start >= 0 && cut.end <= duration && length >= 0.01
  const valid = rangeValid && Object.values(values).every((v) => v && Number.isFinite(Number(v))) &&
    cut.fadeIn >= 0 && cut.fadeOut >= 0 && cut.fadeIn + cut.fadeOut <= length + 1e-6
  const snippet = length >= minClip && length <= maxClip && Number.isInteger(length)

  useEffect(() => {
    const fromQuery = Number(new URLSearchParams(window.location.search).get("bpm"))
    if (fromQuery >= 20 && fromQuery <= 400) setTempo(String(round(fromQuery)))
  }, [])
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url) }, [result])

  function update(patch: Partial<typeof values>) {
    if (pending) return
    if (result) {
      player.current?.pause()
      player.current?.removeAttribute("src")
      setResult(undefined)
      setPosition(0)
    }
    setValues((prev) => ({ ...prev, ...patch }))
    setError("")
  }

  function select(start: number, end: number) {
    update({ start: String(round(start)), end: String(round(end)) })
  }

  function preset(seconds: number) {
    const start = Math.max(0, Math.min(cut.start, duration - seconds))
    select(start, start + seconds)
  }

  function generate() {
    if (!valid) return
    if (result) return result
    setError("")
    try {
      const output = new File([trimAudio(audio, cut)], fileBase(file) + "-cut.wav", { type: "audio/wav" })
      const clip = { file: output, url: URL.createObjectURL(output) }
      if (player.current) player.current.src = clip.url
      setResult(clip)
      return clip
    } catch {
      setError("Не удалось подготовить WAV. Выберите более короткий отрывок.")
    }
  }

  function play() {
    const node = player.current
    if (!node || !generate()) return
    node.currentTime = 0
    void node.play().catch(() => {
      if (node.hasAttribute("src")) setError("Для прослушивания нажмите кнопку воспроизведения в плеере.")
    })
  }

  function download() {
    const clip = generate()
    if (!clip) return
    const a = document.createElement("a")
    a.href = clip.url
    a.download = clip.file.name
    a.click()
  }

  async function send() {
    const clip = generate()
    if (!clip || !snippet) return
    setPending(true)
    try {
      await saveSnippetHandoff(clip.file)
      router.push("/cabinet/tools/story-video")
    } catch {
      setError("Браузер заблокировал перенос. Скачайте WAV и выберите его в редакторе сниппета.")
      setPending(false)
    }
  }

  function field(key: keyof Cut, label: string) {
    return (
      <label className="pm-field">
        {label}
        <input type="number" min={0} max={duration} step="0.001" inputMode="decimal" value={values[key]}
          disabled={pending} onChange={(e) => update({ [key]: e.target.value })} />
      </label>
    )
  }

  return (
    <div className="pm-stack">
      <WaveformSelection audio={audio} duration={duration} start={cut.start} end={cut.end} position={position} select={select} />
      <p className="pm-note">Потяните границы на волне или введите время в секундах. Перетащите середину, чтобы сдвинуть отрывок.</p>
      <div className="pm-grid">
        {field("start", "Начало, с")}
        {field("end", "Конец, с")}
        {field("fadeIn", "Плавное начало, с")}
        {field("fadeOut", "Плавное затухание, с")}
      </div>
      <div className="pm-actions">
        <button type="button" className="pm-btn" onClick={() => select(0, duration)}>Весь трек</button>
        {[minClip, 15, maxClip].filter((v) => v <= duration).map((v) =>
          <button type="button" className="pm-btn" key={v} onClick={() => preset(v)}>{v} с</button>)}
      </div>
      <div className="pm-actions">
        <label className="pm-field">
          По тактам в размере 4/4
          <input type="number" min={20} max={400} step="any" inputMode="decimal" placeholder="Темп в BPM"
            value={tempo} onChange={(e) => setTempo(e.target.value)} />
        </label>
        {[4, 8, 16].map((n) => <button type="button" key={n} className="pm-btn"
          disabled={bpm < 20 || bpm > 400 || 240 * n / bpm > duration}
          onClick={() => preset(240 * n / bpm)}>{n} {n === 4 ? "такта" : "тактов"}</button>)}
      </div>
      {tempo && (bpm < 20 || bpm > 400) && <p className="pm-error">Введите темп от 20 до 400 BPM.</p>}
      {valid ? <p className="pm-ok">Выделено {length} с</p> :
        <p className="pm-error" role="alert">Проверьте время начала и конца. Отрывок должен длиться от 0,01 с, а сумма переходов не должна превышать его длину.</p>}
      <div className="pm-actions">
        <button type="button" className="pm-btn" disabled={!valid || pending} onClick={play}>Слушать отрывок</button>
        <label className="inline-flex items-center gap-2"><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />Повторять для проверки стыка</label>
      </div>
      <audio ref={player} controls loop={loop} aria-label="Выделенный отрывок" style={{ display: result ? "block" : "none" }}
        onTimeUpdate={({ currentTarget }) => setPosition(Math.min(1, currentTarget.currentTime / currentTarget.duration || 0))} />
      <div className="pm-actions">
        <button type="button" className="pm-btn pm-primary" disabled={!valid || pending} onClick={download}>Скачать WAV</button>
        <span className="pm-note">44,1 кГц · 16 бит</span>
      </div>
      {duration >= minClip && (
        <div className="pm-box pm-stack">
          <h3>Сделать сниппет</h3>
          {snippet ? <>
            <p className="pm-note">В кабинете откройте или создайте проект и нажмите «Взять отрывок». Файл доступен в этой вкладке в течение 30 минут.</p>
            <button type="button" className="pm-btn" disabled={!valid || pending} onClick={send}>
              {pending ? "Переносим..." : "Перейти к созданию сниппета"}
            </button>
          </> : <>
            <p className="pm-note">Выберите от {minClip} до {maxClip} целых секунд для ролика.</p>
            {length > maxClip && <button type="button" className="pm-btn" onClick={() => preset(maxClip)}>Выделить первые {maxClip} с отрывка</button>}
            {length > minClip && length < maxClip && <button type="button" className="pm-btn" onClick={() => preset(Math.floor(length))}>Выделить {Math.floor(length)} с</button>}
          </>}
        </div>
      )}
      {error && <p className="pm-error" role="alert">{error}</p>}
    </div>
  )
}

export default function TrimAudio() {
  return <AudioEditor example={
    <span className="pm-audio-example">
      <svg viewBox="0 0 320 60" aria-hidden>
        <rect x="76" width="168" height="60" rx="4" fill="currentColor" opacity=".12" />
        {Array.from({ length: 64 }, (_, i) => {
          const h = 3 + (i * 13 % 15) + (i * 7 % 11)
          return <rect key={i} x={i * 5} y={30 - h} width="3" height={h * 2} rx="1.5"
            fill={i > 15 && i < 49 ? "currentColor" : "#786f7c"} />
        })}
        <path d="M76 0v60 M244 0v60" stroke="currentColor" strokeWidth="2" />
      </svg>
      <span className="pm-note">Выделите отрывок на волне и скачайте WAV</span>
    </span>
  }>{(source) => <TrimEditor {...source} />}</AudioEditor>
}
