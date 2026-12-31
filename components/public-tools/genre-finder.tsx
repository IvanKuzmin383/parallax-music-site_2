"use client"

import { useEffect, useRef, useState } from "react"
import { Disc3, Play } from "lucide-react"
import { AudioEditor, type AudioSource } from "@/lib/public-tools/audio-editor"
import { sampleRecording, minSeconds, sampleRate, type GenreResult } from "@/lib/public-tools/music-genre"
import type { GenreMessage } from "@/lib/public-tools/genre.worker"
import { time } from "@/lib/public-tools/track-player"
import { CopyButton } from "./controls"

type Status = { total: number; done: number } | { error: string } | { result: GenreResult }
const failure = "Не удалось запустить распознавание. Проверьте подключение и повторите попытку."

function GenreEditor({ audio, url }: AudioSource) {
  const player = useRef<HTMLAudioElement>(null)
  const [range, setRange] = useState({ start: 0, end: audio.duration })
  const [status, setStatus] = useState<Status>({ total: 0, done: 0 })
  const [playError, setPlayError] = useState(false)
  const [stopped, setStopped] = useState(false)
  const busy = "done" in status && !stopped
  const whole = range.start === 0 && range.end === audio.duration

  useEffect(() => {
    if (stopped) return
    const windows = sampleRecording(audio, range.start, range.end)
    if (windows.length < 3) {
      setStatus({ error: "Слишком мало звука. Выберите другой участок или проверьте уровень записи." })
      return
    }
    const total = windows.length
    setStatus({ done: 0, total })
    let job: Worker | undefined
    let disposed = false
    function fail() {
      if (!disposed) setStatus({ error: failure })
      job?.terminate()
    }
    try {
      job = new Worker(new URL("../../lib/public-tools/genre.worker.ts", import.meta.url), { type: "module" })
      job.onerror = job.onmessageerror = fail
      job.onmessage = ({ data }: MessageEvent<GenreMessage>) => {
        if (disposed) return
        if ("error" in data) fail()
        else if ("result" in data) {
          setStatus(data)
          job?.terminate()
        } else setStatus({ done: data.done, total })
      }
      job.postMessage(windows, windows.map(w => w.samples.buffer))
    } catch { fail() }
    return () => { disposed = true; job?.terminate() }
  }, [range, audio, stopped])

  function nearCursor() {
    const start = Math.min(Math.floor(player.current?.currentTime ?? 0), Math.floor(audio.duration - 15))
    setRange({ start, end: start + 15 })
    setStopped(false)
  }

  function listen(at: number) {
    if (!player.current) return
    player.current.currentTime = Math.max(0, at - 1)
    setPlayError(false)
    void player.current.play().catch(() => setPlayError(true))
  }

  return <div className="pm-stack">
    <audio controls preload="metadata" ref={player} src={url} aria-label="Прослушать запись" />
    <div className="pm-actions">
      <button className="pm-btn" aria-pressed={whole} disabled={busy && whole}
        onClick={() => { setRange({ start: 0, end: audio.duration }); setStopped(false) }}>Весь трек</button>
      {audio.duration > 15 && <button className="pm-btn" aria-pressed={!whole} onClick={nearCursor}>15 с от курсора</button>}
      {busy && <button className="pm-btn" onClick={() => setStopped(true)}>Остановить</button>}
      {!whole && <span className="pm-note">{time(range.start)} - {time(range.end)}</span>}
    </div>
    {stopped ? <button className="pm-btn" onClick={() => setStopped(false)}>Запустить снова</button> :
      "done" in status ? <div className="pm-stack" role="status">
        {status.done ? `Проверяем фрагменты · ${status.done} из ${status.total}` : "Загружаем модель распознавания…"}
        <progress className="w-full accent-[#ff3155]" value={status.done} max={status.total || 1} />
      </div> : "error" in status ? <p className="pm-error" role="alert">{status.error}</p> :
        <Matches result={status.result} listen={listen} />}
    {playError && <p className="pm-error">Нажмите кнопку воспроизведения в плеере.</p>}
  </div>
}

function Matches({ result, listen }: { result: GenreResult; listen: (at: number) => void }) {
  const { count, total, genres, timbres } = result
  if (!genres.length) return <div className="pm-box pm-stack" role="status">
    <h2>{result.enough ? "Жанр неоднозначен" : "Мало музыкальных фрагментов"}</h2>
    <p>Попробуйте участок с выраженной мелодией и ритмом. Для речи, отдельных звуков или редких жанров модель может не найти совпадений.</p>
  </div>
  return <div className="pm-grid">
    <section className="pm-box pm-stack" aria-live="polite">
      <h2>{result.weak ? "Возможные направления" : "Ближе всего по звучанию"}</h2>
      {genres.map(({ name, english, hits, time: at }) => <div key={name} className="pm-row">
        <div><h3>{name}</h3><span className="pm-note">{english} · {hits} из {count}</span></div>
        <button className="pm-btn" aria-label={"Послушать пример · " + name} onClick={() => listen(at)}>
          <Play />{time(at)}
        </button>
      </div>)}
      <CopyButton value={genres.map(g => g.english).join(", ")}>Скопировать стили для Suno</CopyButton>
    </section>
    <section className="pm-box pm-stack">
      <h2>Как читать результат</h2>
      {result.weak && <p>Сходство слабое или несколько стилей близки. Проверьте ещё один характерный участок.</p>}
      <p>Музыка распознана в {count} из {total} фрагментов. Числа рядом со стилями показывают, в скольких из них модель нашла признаки жанра. В одном отрывке могут сочетаться несколько стилей.</p>
      {timbres.length > 0 && <p className="pm-note">Также слышны признаки · {timbres.map(t => t.name).join(", ")}</p>}
      <p className="pm-note">Нажмите на время, чтобы послушать пример. Для релиза выберите наиболее подходящий жанр на слух.</p>
    </section>
  </div>
}

export default function GenreFinder() {
  return <div className="pm-stack">
    <AudioEditor decodeRate={() => sampleRate} example={<span className="pm-audio-example">
      <Disc3 size={44} strokeWidth={1.4} aria-hidden />
      <span className="pm-note">От {minSeconds} секунд · до трёх вариантов жанра</span>
    </span>}>
      {source => source.audio.duration < minSeconds ?
        <p role="alert" className="pm-error">Выберите запись от {minSeconds} секунд.</p> : <GenreEditor {...source} />}
    </AudioEditor>
    <p className="pm-note">При первом анализе браузер загрузит модель <a className="underline" href="/genre/NOTICE.txt" target="_blank" rel="noreferrer">YAMNet</a> (3,6 МБ). Запись остаётся на устройстве.</p>
  </div>
}
