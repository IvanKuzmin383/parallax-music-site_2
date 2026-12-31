"use client"

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react"
import { Upload } from "lucide-react"
import { MAX_CABINET_WAV_BYTES, MAX_CABINET_WAV_MB } from "@/lib/cabinet-wav-upload-limits"
import { audioDuration } from "./audio-editor-duration"

export type AudioSource = { audio: AudioBuffer; file: File; url: string }

export function fileBase(file: File) {
  return file.name.replace(/\.[^.]+$/, "") || "audio"
}

const maxMinutes = 10

export function AudioEditor({ children, example, decodeRate }: {
  example: ReactNode
  children: (source: AudioSource) => ReactNode
  decodeRate?: (data: Uint8Array) => number
}) {
  const [source, setSource] = useState<AudioSource>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [drag, setDrag] = useState(false)
  const version = useRef(0)
  useEffect(() => () => { version.current++ }, [])
  useEffect(() => () => { if (source) URL.revokeObjectURL(source.url) }, [source])

  async function load(file?: File) {
    if (!file || busy) return
    if (file.size > MAX_CABINET_WAV_BYTES) {
      setError("Выберите аудио до " + MAX_CABINET_WAV_MB + " МБ.")
      return
    }
    const token = ++version.current
    setBusy(true)
    setSource(undefined)
    setError("")
    const url = URL.createObjectURL(file)
    let accepted = false
    try {
      const duration = await audioDuration(url)
      if (Number.isFinite(duration) && duration > maxMinutes * 60 + 1) {
        setError("Файл длиннее " + maxMinutes + " минут.")
        return
      }
      if (version.current !== token) return
      const data = await file.arrayBuffer()
      const context = new OfflineAudioContext(2, 1, decodeRate?.(new Uint8Array(data)) ?? 44100)
      const audio = await context.decodeAudioData(data)
      if (version.current !== token) return
      if (audio.duration > maxMinutes * 60 || audio.duration < 0.1) {
        setError("Выберите запись от 0,1 секунды до " + maxMinutes + " минут.")
      } else if (audio.numberOfChannels > 2) {
        setError("Поддерживаются только моно и стерео.")
      } else {
        setSource({ audio, file, url })
        accepted = true
      }
    } catch {
      if (version.current === token) setError("Не удалось прочитать аудио. Попробуйте WAV или MP3.")
    } finally {
      if (!accepted) URL.revokeObjectURL(url)
      if (version.current === token) setBusy(false)
    }
  }

  return (
    <div className="pm-stack">
      <label
        className={(source ? "pm-btn max-w-full" : "pm-drop") +
          " cursor-pointer focus-within:ring-2 " + (drag ? "ring-2 ring-[#ff627c]" : "")}
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void load(e.dataTransfer.files[0]) }}
      >
        <input type="file" className="sr-only" accept="audio/*,.wav,.mp3,.flac,.m4a,.ogg"
          disabled={busy} onChange={(e) => { void load(e.target.files?.[0]); e.target.value = "" }} />
        {source ? <Upload size={20} aria-hidden /> : example}
        <span>{busy ? "Читаем аудио..." : source ? "Заменить аудио" : "Выбрать или перетащить аудио"}</span>
        {!source && <span className="pm-note">MP3, WAV, другие форматы браузера · до {MAX_CABINET_WAV_MB} МБ и {maxMinutes} минут</span>}
      </label>
      {error && <p className="pm-error" role="alert">{error}</p>}
      {source && (
        <Fragment key={source.url}>
          <div className="pm-note break-all">{source.file.name} · {source.audio.duration.toFixed(3)} с · {source.audio.numberOfChannels === 2 ? "стерео" : "моно"}</div>
          {children(source)}
        </Fragment>
      )}
    </div>
  )
}
