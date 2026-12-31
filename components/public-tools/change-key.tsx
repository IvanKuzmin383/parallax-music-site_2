"use client"

import { useEffect, useRef, useState } from "react"
import { AudioEditor, fileBase, type AudioSource } from "@/lib/public-tools/audio-editor"
import type { PitchRequest, PitchResponse } from "@/lib/public-tools/pitch.worker"

function PitchEditor({ audio, url, file }: AudioSource) {
  const [steps, setSteps] = useState(1)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState("")
  const [wav, setWav] = useState("")
  const [original, setOriginal] = useState(true)
  const worker = useRef<Worker | null>(null)
  const before = useRef<HTMLAudioElement>(null)
  const after = useRef<HTMLAudioElement>(null)
  const busy = progress !== null
  const label = (steps > 0 ? "+" : "") + steps

  useEffect(() => () => { worker.current?.terminate() }, [])
  useEffect(() => () => { if (wav) URL.revokeObjectURL(wav) }, [wav])

  function compare(useOriginal: boolean) {
    if (useOriginal === original) return
    const a = useOriginal ? after.current : before.current
    const b = useOriginal ? before.current : after.current
    if (a && b) {
      const wasPlaying = !a.paused
      a.pause()
      b.currentTime = a.ended ? 0 : a.currentTime
      b.volume = a.volume
      b.muted = a.muted
      if (wasPlaying) void b.play().catch(() => undefined)
    }
    setOriginal(useOriginal)
  }

  function cancel() {
    worker.current?.terminate()
    worker.current = null
    setProgress(null)
  }

  function adjust(value: number) {
    compare(true)
    setSteps(value)
    setError("")
    setWav("")
  }

  function fail() {
    cancel()
    setError("Обработка не удалась. Попробуйте более короткую запись или другой браузер.")
  }

  function render() {
    setError("")
    setProgress(0)
    try {
      const task = new Worker(new URL("../../lib/public-tools/pitch.worker.ts", import.meta.url), { type: "module" })
      worker.current = task
      task.onerror = fail
      task.onmessageerror = fail
      task.onmessage = ({ data }: MessageEvent<PitchResponse>) => {
        if (worker.current !== task) return
        if ("percent" in data) {
          setProgress(data.percent)
        } else if ("wav" in data) {
          cancel()
          before.current?.pause()
          setWav(URL.createObjectURL(data.wav))
          setOriginal(false)
        } else fail()
      }
      const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i).slice())
      task.postMessage({ channels, sampleRate: audio.sampleRate, steps } satisfies PitchRequest, channels.map((c) => c.buffer))
    } catch {
      fail()
    }
  }

  return (
    <div className="pm-stack">
      <div className="pm-box pm-stack">
        <label className="pm-field">
          <span>Сдвиг в полутонах <strong className="text-base tabular-nums">{label}</strong></span>
          <input type="range" min="-12" max="12" step="1" value={steps} disabled={busy}
            onChange={(e) => adjust(e.target.valueAsNumber)} />
        </label>
        <div className="pm-actions">
          <button type="button" className="pm-btn" disabled={busy || steps === -12} onClick={() => adjust(steps - 1)}>-1</button>
          <button type="button" className="pm-btn" disabled={busy || !steps} onClick={() => adjust(0)}>Сбросить</button>
          <button type="button" className="pm-btn" disabled={busy || steps === 12} onClick={() => adjust(steps + 1)}>+1</button>
        </div>
        <p className="pm-note">12 полутонов составляют октаву. При большом сдвиге тембр и атака могут измениться.</p>
        {!wav && (busy ? (
          <div className="pm-actions">
            <progress max={100} value={progress} aria-label="Обработка аудио" />
            <span role="status">{progress === 100 ? "Записываем WAV..." : progress + "%"}</span>
            <button type="button" className="pm-btn" onClick={cancel}>Отменить</button>
          </div>
        ) : (
          <button type="button" className="pm-btn pm-primary" disabled={!steps} onClick={render}>Изменить тональность</button>
        ))}
        {error && <p className="pm-error" role="alert">{error}</p>}
      </div>
      {wav ? (
        <div className="pm-actions">
          <button type="button" className={"pm-btn" + (original ? " pm-primary" : "")}
            aria-pressed={original} onClick={() => compare(true)}>Оригинал</button>
          <button type="button" className={"pm-btn" + (original ? "" : " pm-primary")}
            aria-pressed={!original} onClick={() => compare(false)}>Результат {label}</button>
        </div>
      ) : <h3>Оригинал</h3>}
      <audio ref={before} controls src={url} aria-label="Оригинал" style={{ display: original ? "block" : "none" }} />
      {wav && <>
        <audio ref={after} controls src={wav} aria-label="Изменённая тональность" style={{ display: original ? "none" : "block" }} />
        <p className="pm-note">Переключайте версии во время прослушивания. Позиция сохранится.</p>
        <div className="pm-actions">
          <a className="pm-btn pm-primary" href={wav} download={fileBase(file) + "-key" + label + ".wav"}>Скачать WAV</a>
          <span className="pm-note">44,1 кГц · 16 бит</span>
        </div>
      </>}
    </div>
  )
}

export default function ChangeKey() {
  return <AudioEditor example={
    <span className="pm-audio-example">
      <span className="pm-pitch" aria-hidden>До <span>→</span> <b>Ре</b></span>
      <span className="pm-note">Пример · на 2 полутона выше, темп сохраняется</span>
    </span>
  }>{(source) => <PitchEditor {...source} />}</AudioEditor>
}
