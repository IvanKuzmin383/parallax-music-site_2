"use client"

import { useEffect, useRef, useState } from "react"
import { AudioEditor, type AudioSource } from "@/lib/public-tools/audio-editor"
import { checkDuration } from "@/lib/public-tools/audio-editor-duration"
import { MAX_CABINET_WAV_BYTES } from "@/lib/cabinet-wav-upload-limits"
import { parseWavFmtChunk } from "@/lib/wav-parse-stereo"
import type { Analysis } from "@/lib/public-tools/track-analysis"
import type { AnalysisMessage } from "@/lib/public-tools/track.worker"
import { TrackReport } from "./track-report"
import styles from "./track-analysis.module.css"

export type Recording = { audio: AudioBuffer; file: File; report: Analysis; format: string }

function decodeRate(bytes: Uint8Array) {
  return parseWavFmtChunk(bytes)?.sampleRate === 48000 ? 48000 : 44100
}

async function decode(file: File) {
  if (!file.size || file.size > MAX_CABINET_WAV_BYTES) throw new Error()
  await checkDuration(file, 10)
  const data = await file.arrayBuffer()
  const ctx = new OfflineAudioContext(2, 1, decodeRate(new Uint8Array(data)))
  const audio = await ctx.decodeAudioData(data)
  if (audio.numberOfChannels > 2 || audio.duration < .1 || audio.duration > 600) throw new Error()
  return audio
}

function useAnalysis(file?: File, source?: AudioBuffer) {
  const [record, setRecord] = useState<Recording>()
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState("")
  useEffect(() => {
    setRecord(undefined)
    setProgress(0)
    setError("")
    if (!file) return
    let disposed = false
    let worker: Worker | undefined
    function fail() {
      worker?.terminate()
      if (!disposed) setError("Не удалось разобрать файл. Попробуйте моно или стерео WAV до 10 минут и 120 МБ.")
    }
    async function run(file: File) {
      const audio = source ?? await decode(file)
      const fmt = parseWavFmtChunk(new Uint8Array(await file.slice(0, 65536).arrayBuffer()))
      if (disposed) return
      const type = file.name.split(".").pop()?.toUpperCase()
      const format = (fmt ? "WAV · " + fmt.sampleRate + " Гц · " + fmt.bitsPerSample + " бит" : type) +
        " · ≈ " + Math.round(file.size * 8 / audio.duration / 1000) + " кбит/с" +
        (fmt?.sampleRate === audio.sampleRate ? "" : " · анализ " + audio.sampleRate + " Гц")
      worker = new Worker(new URL("../../lib/public-tools/track.worker.ts", import.meta.url), { type: "module" })
      worker.onerror = worker.onmessageerror = fail
      worker.onmessage = ({ data }: MessageEvent<AnalysisMessage>) => {
        if (disposed) return
        if ("progress" in data) setProgress(data.progress)
        else if ("result" in data) {
          worker?.terminate()
          setRecord({ file, audio, format, report: data.result })
        } else fail()
      }
      const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i).slice())
      worker.postMessage({ channels, rate: audio.sampleRate }, channels.map(c => c.buffer))
    }
    void run(file).catch(fail)
    return () => { disposed = true; worker?.terminate() }
  }, [file, source])
  return { track: record?.file === file ? record : undefined, progress, error }
}

function AnalysisEditor({ audio, file }: AudioSource) {
  const main = useAnalysis(file, audio)
  const [other, setOther] = useState<File>()
  const reference = useAnalysis(other)
  const input = useRef<HTMLInputElement>(null)
  if (main.error) return <p role="alert" className="pm-error">{main.error}</p>
  if (!main.track) return <div role="status" className="pm-stack">
    Анализируем запись · {main.progress}%
    <progress className="w-full accent-[#ff3155]" value={main.progress} max={100} />
  </div>
  return <>
    <div className="pm-row">
      <div className="pm-note">{main.track.format}</div>
      <div className="pm-actions">
        <input ref={input} hidden type="file" accept="audio/*,.wav,.mp3,.flac,.m4a,.ogg" aria-label="Референс"
          onChange={e => { if (e.target.files?.[0]) setOther(e.target.files[0]); e.target.value = "" }} />
        <button className="pm-btn" onClick={() => input.current?.click()}>{other ? "Заменить референс" : "Сравнить с референсом"}</button>
        {other && <button className="pm-btn" onClick={() => setOther(undefined)}>Убрать</button>}
      </div>
    </div>
    {other && <p role="status" className="pm-note break-all">Референс · {other.name} · {reference.error ||
      reference.track?.format || "Анализируем " + reference.progress + "%"}</p>}
    <TrackReport main={main.track} reference={reference.track} />
  </>
}

export default function TrackAnalysis() {
  return <AudioEditor decodeRate={decodeRate} example={
    <span className="pm-audio-example" aria-hidden>
      <svg viewBox="0 0 360 70" fill="none" strokeWidth="2.5" strokeLinecap="round">
        {Array.from({ length: 90 }, (_, i) => {
          const h = 2 + Math.round(Math.abs(Math.sin(i * 1.21) * Math.sin(i / 11)) * (i > 36 && i < 68 ? 30 : 19))
          return <path key={i} d={`M${2 + 4*i} ${35-h}v${2*h}`} stroke="currentColor" opacity={i > 36 && i < 68 ? 1 : .45} />
        })}
      </svg>
      <span className={styles.legend}>BPM · Тональность · LUFS · Спектр</span>
    </span>
  }>{source => <AnalysisEditor {...source} />}</AudioEditor>
}
