"use client"

import { useEffect, useMemo, useRef, useState, type RefObject } from "react"
import { AudioLines, Check, Clock3, Download, FileText, Plus, Trash2, Undo2, Upload } from "lucide-react"
import { MAX_CABINET_WAV_BYTES, MAX_CABINET_WAV_MB } from "@/lib/cabinet-wav-upload-limits"
import { fileBase } from "@/lib/public-tools/audio-editor"
import { audioDuration } from "@/lib/public-tools/audio-editor-duration"
import {
  activeLine, inspectLrc, lrcText, maxLrcLength, maxLrcRows, parseLrc, readStamp,
  shiftRows, stamp, type LrcRow, type LrcSong,
} from "@/lib/public-tools/lrc-editor"
import { CopyButton } from "./controls"
import styles from "./lrc-editor.module.css"

type Recording = { url: string; file: File; duration: number }
type Session = { song: LrcSong; selected: number; name: string }

function download(value: string, name: string) {
  const blob = new Blob([value], { type: "text/plain;charset=utf-8" })
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

function Preview({ song, times, ticks }: { song: LrcSong; times: (number | null)[]; ticks: number }) {
  const line = activeLine(times, ticks)
  return <div className={styles.preview}>
    <span>{song.rows[line - 1]?.text}</span>
    <strong>{line < 0 ? "До первой строки" : song.rows[line].text || "Пауза"}</strong>
    <span>{song.rows[line + 1]?.text}</span>
  </div>
}

// Keep playback updates independent of the editable text and the row list.
function Transport({ recording, player, song, times, onError }: {
  recording: Recording
  player: RefObject<HTMLAudioElement | null>
  song?: LrcSong
  times: (number | null)[]
  onError: () => void
}) {
  const [ticks, setTicks] = useState(0)
  const [rate, setRate] = useState(1)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!playing) return
    const handle = window.setInterval(() => {
      if (player.current) setTicks(Math.floor(player.current.currentTime * 100))
    }, 60)
    return () => window.clearInterval(handle)
  }, [playing, player])
  return <>
    <span className="pm-note break-all">{recording.file.name}</span>
    <audio ref={player} src={recording.url} controls preload="metadata"
      aria-label="Плеер записи" onRateChange={e => setRate(e.currentTarget.playbackRate)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onTimeUpdate={e => setTicks(Math.floor(e.currentTarget.currentTime * 100))}
      onError={onError} />
    <div className="pm-actions">
      <strong className={styles.clock}>{stamp(ticks)}</strong>
      <button type="button" className="pm-btn" onClick={() => {
        const audio = player.current
        if (audio) audio.currentTime = Math.max(0, audio.currentTime - 2)
      }}>-2 с</button>
      <label className={styles.rate}>Скорость
        <select value={rate} onChange={e => { if (player.current) player.current.playbackRate = Number(e.target.value) }}>
          {Array.from(new Set([.5, .75, 1, 1.25, rate])).sort((a, b) => a - b).map(n =>
            <option value={n} key={n}>{n.toLocaleString("ru-RU")}×</option>)}
        </select>
      </label>
    </div>
    {song && <Preview song={song} times={times} ticks={ticks} />}
  </>
}

export default function LrcEditor() {
  const [recording, setRecording] = useState<Recording>()
  const [audioBusy, setAudioBusy] = useState(false)
  const [audioError, setAudioError] = useState("")
  const [session, setSession] = useState<Session>({ song: { rows: [], metadata: [] }, selected: 0, name: "lyrics" })
  const [draft, setDraft] = useState<string | null>("")
  const [notice, setNotice] = useState("")
  const [reading, setReading] = useState(false)
  const [drag, setDrag] = useState(false)
  const player = useRef<HTMLAudioElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [history, setHistory] = useState<Session[]>([])
  const lastEdit = useRef("")
  const live = useRef(true)
  const { song, selected } = session
  const editing = draft === null
  const rows = song.rows
  const duration = recording?.duration
  const report = useMemo(() => inspectLrc(rows, duration), [rows, duration])
  const content = useMemo(() => lrcText(song), [song])
  const filename = recording ? fileBase(recording.file) : session.name

  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  useEffect(() => () => { if (recording) URL.revokeObjectURL(recording.url) }, [recording])

  useEffect(() => {
    const box = list.current
    const row = box?.children[selected]
    if (!(row instanceof HTMLElement) || !box) return
    const top = row.offsetTop, bottom = top + row.offsetHeight
    if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight
    if (top < box.scrollTop) box.scrollTop = top
  }, [selected, editing])

  async function loadAudio(file?: File) {
    if (!file || audioBusy) return
    setAudioError("")
    if (!file.size || file.size > MAX_CABINET_WAV_BYTES) {
      setAudioError("Выберите непустую запись до " + MAX_CABINET_WAV_MB + " МБ.")
      return
    }
    player.current?.pause()
    setAudioBusy(true)
    const url = URL.createObjectURL(file)
    let accepted = false
    try {
      const length = await audioDuration(url)
      if (!Number.isFinite(length) || length <= 0) throw new Error()
      if (!live.current) return
      setRecording({ file, duration: length, url })
      accepted = true
    } catch {
      setAudioError("Не удалось открыть аудио. Проверьте файл или выберите другую запись.")
    } finally {
      if (!accepted) URL.revokeObjectURL(url)
      setAudioBusy(false)
    }
  }

  function commit(next: Session, field = "") {
    if (rows.length && (!field || field !== lastEdit.current)) {
      setHistory(previous => [...previous.slice(-49), session])
    }
    lastEdit.current = field
    setSession(next)
    setNotice("")
  }
  function update(rows: LrcRow[], index = selected, field = "") {
    commit({ ...session, selected: index, song: { ...song, rows } }, field)
  }
  function undo() {
    const saved = history.at(-1)
    if (!saved) return
    setHistory(previous => previous.slice(0, -1))
    lastEdit.current = ""
    setSession(saved)
    setNotice("")
  }
  function select(index: number) {
    lastEdit.current = ""
    setSession(prev => ({ ...prev, selected: index }))
    setNotice("")
  }
  function open(text: string, name: string) {
    try {
      const parsed = parseLrc(text)
      const first = parsed.rows.findIndex(row => !row.time)
      commit({ song: parsed, selected: Math.max(0, first), name })
      setDraft(null)
    } catch (e) {
      setNotice((e as Error).message)
    }
  }
  async function importText(file?: File) {
    if (!file) return
    setReading(true)
    try {
      if (file.size > 4 * maxLrcLength) {
        setNotice("Размер файла с текстом превышает 400 КБ.")
        return
      }
      open(await file.text(), fileBase(file))
    } catch {
      setNotice("Не удалось прочитать файл. Попробуйте вставить текст вручную.")
    } finally {
      setReading(false)
    }
  }
  function edit(i: number, patch: Partial<LrcRow>) {
    const next = rows.slice()
    next[i] = { ...rows[i], ...patch }
    update(next, i, i + "-" + Object.keys(patch)[0])
  }
  function mark() {
    const audio = player.current
    if (!recording || !audio || !editing || audioBusy) return
    const at = Math.floor(audio.currentTime * 100)
    if (at >= recording.duration * 100 || audio.ended) {
      setNotice("Переместите плеер к началу нужной фразы.")
      return
    }
    const next = rows.slice()
    next[selected] = { ...rows[selected], time: stamp(at) }
    update(next, Math.min(selected + 1, rows.length - 1))
  }
  function shift(delta: number, only?: number) {
    const next = shiftRows(rows, delta, only, duration)
    if (!next) return setNotice("Сдвиг выходит за границы записи. Проверьте крайние метки.")
    update(next)
  }
  function jump(at: number) {
    const audio = player.current
    if (!audio || !recording) return
    audio.currentTime = Math.max(0, Math.min(at, recording.duration))
  }
  useEffect(() => {
    if (!editing || !recording) return
    function key(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || e.defaultPrevented) return
      if (e.target instanceof HTMLElement &&
        (e.target.isContentEditable || e.target.closest("input:not([type=file]),textarea,select,dialog,[role=dialog]"))) return
      if (e.code === "KeyS") {
        e.preventDefault()
        if (!e.repeat) mark()
      }
    }
    document.addEventListener("keydown", key)
    return () => document.removeEventListener("keydown", key)
  })

  function selectRow(index: number) {
    select(index)
    const at = report.times[index]
    if (at !== null) jump(at / 100)
  }
  function nudge(only?: number) {
    const disabled = only === undefined ? !report.count : report.times[only] === null
    return <div className={styles.nudge}>
      <span>{only === undefined ? "Все метки" : "Строка " + (only + 1)}</span>
      {[-10, 10].map(delta =>
        <button type="button" className="pm-btn" key={delta} disabled={disabled}
          aria-label={(only === undefined ? "Все метки" : "Текущая строка") + (delta < 0 ? " раньше" : " позже") + " на 0,1 с"}
          onClick={() => shift(delta, only)}>{delta < 0 ? "-0,1 с" : "+0,1 с"}</button>)}
    </div>
  }

  return <div className={"pm-stack " + styles.editor}>
    <div className="pm-grid">
      <section className="pm-stack pm-box">
        <h2>Запись</h2>
        <label className={(recording ? "pm-btn " : "pm-drop ") + styles.audio} data-drag={drag}
          onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); void loadAudio(e.dataTransfer.files[0]) }}>
          <input className="sr-only" type="file" accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg" disabled={audioBusy}
            aria-label="Аудиозапись" onChange={e => { void loadAudio(e.target.files?.[0]); e.target.value = "" }} />
          {recording ? <Upload size={16} /> : <AudioLines color="#ff8296" size={30} />}
          <span>{audioBusy ? "Читаем запись..." : recording ? "Заменить аудио" : "Выбрать или перетащить аудио"}</span>
          {!recording && <span className="pm-note">MP3, WAV и другие форматы браузера · до {MAX_CABINET_WAV_MB} МБ</span>}
        </label>
        {audioError && <p className="pm-error" role="alert">{audioError}</p>}
        {recording ? <Transport key={recording.url} recording={recording} player={player} song={editing ? song : undefined}
          times={report.times} onError={() => setAudioError("Ошибка воспроизведения. Попробуйте другую запись.")} />
          : <p className="pm-note">Можно сразу открыть LRC и править время вручную. Для разметки на слух выберите финальную запись.</p>}
        {editing && <>
          {recording && <>
            <p className="pm-note">Включите трек и нажимайте S (Ы) или кнопку в начале каждой фразы. Для повтора выберите номер нужной строки.</p>
            <div className={styles.target}>
              <span className="pm-note">Строка {selected + 1} из {rows.length}{rows[selected].time && " · " + rows[selected].time}</span>
              <strong>{rows[selected].text || "Пауза"}</strong>
              <button type="button" className="pm-btn pm-primary" onClick={mark} disabled={audioBusy}
                aria-keyshortcuts="S"><Clock3 />{rows[selected].time ? "Заменить метку" : "Отметить строку"}</button>
            </div>
          </>}
          {nudge(selected)}
          {nudge()}
          <button type="button" className="pm-btn" onClick={undo} disabled={!history.length}><Undo2 />Отменить действие</button>
        </>}
      </section>
      <section className="pm-stack pm-box">
        <div className="pm-actions">
          <h2>Текст песни</h2>
          {editing && <button type="button" className="pm-btn" onClick={() => {
            player.current?.pause()
            setDraft(content)
            setNotice("")
          }}>Править целиком</button>}
        </div>
        {draft !== null ? <>
          <label className="pm-field">Вставьте по одной фразе на строку
            <textarea rows={7} value={draft} disabled={reading} maxLength={maxLrcLength}
              placeholder="Слова песни или строки с метками [00:12.34]" onChange={e => { setDraft(e.target.value); setNotice("") }} />
          </label>
          <div className="pm-actions">
            <button type="button" className="pm-btn pm-primary" disabled={reading || !draft.trim()}
              onClick={() => open(draft, session.name)}>{rows.length ? "Применить" : "Начать разметку"}</button>
            <label className="pm-btn cursor-pointer focus-within:ring-2"><FileText />Открыть TXT или LRC
              <input type="file" className="sr-only" accept=".txt,.lrc,text/plain" aria-label="Файл TXT или LRC" disabled={reading}
                onChange={e => { void importText(e.target.files?.[0]); e.target.value = "" }} />
            </label>
            {!!rows.length && <button type="button" className="pm-btn" disabled={reading}
              onClick={() => { setDraft(null); setNotice("") }}>Отмена</button>}
          </div>
          <p className="pm-note">До 1 000 строк в UTF-8. Удалите названия секций, если их не нужно показывать слушателю.</p>
        </> : <>
          <div className="pm-actions">
            <span className="pm-note">Метки · {report.count} из {rows.length}</span>
            <button type="button" className="pm-btn pm-icon" title="Добавить строку после выбранной"
              aria-label="Добавить строку после выбранной" disabled={rows.length >= maxLrcRows}
              onClick={() => {
                const next = rows.slice()
                next.splice(selected + 1, 0, { time: "", text: "" })
                update(next, selected + 1)
              }}><Plus /></button>
            <button type="button" className="pm-btn pm-icon" aria-label="Удалить выбранную строку" title="Удалить выбранную строку"
              disabled={rows.length < 2}
              onClick={() => update(rows.filter((_, i) => i !== selected), Math.min(selected, rows.length - 2))}><Trash2 /></button>
          </div>
          <p className="pm-note">Метки в минутах, секундах и сотых. Пустая строка с меткой скрывает слова на время паузы.</p>
          <div className={styles.lines} ref={list}>
            {rows.map((row, i) => {
              const bad = report.issues[i] && row.time !== ""
              return <div key={i} className={styles.line} data-selected={selected === i}>
                <button type="button" className="pm-btn pm-icon" aria-pressed={selected === i}
                  aria-label={"Выбрать строку " + (i + 1)} onClick={() => selectRow(i)}>{i + 1}</button>
                <input aria-label={"Время строки " + (i + 1)} value={row.time} placeholder="00:00.00"
                  onFocus={() => select(i)} onChange={e => edit(i, { time: e.target.value })} aria-invalid={Boolean(bad)}
                  onBlur={() => {
                    const at = readStamp(row.time)
                    if (at !== null && stamp(at) !== row.time) edit(i, { time: stamp(at) })
                  }} />
                <input aria-label={"Текст строки " + (i + 1)} value={row.text} placeholder="Пауза"
                  onFocus={() => select(i)} onChange={e => edit(i, { text: e.target.value })} />
                {bad && <small className="pm-error">{report.issues[i]}</small>}
              </div>
            })}
          </div>
          {report.ready ? <span className="pm-actions pm-ok"><Check size={16} />Все строки размечены</span> :
            <div className="pm-actions">
              <button className="pm-btn" type="button" onClick={() => select(report.first)}>К строке {report.first + 1}</button>
              <span className="pm-note">{report.issues[report.first]}</span>
            </div>}
        </>}
        {notice && <p className="pm-error" role="alert">{notice}</p>}
      </section>
    </div>
    {editing && <div className="pm-stack">
      <div className="pm-actions">
        <button className="pm-btn pm-primary" type="button" disabled={!report.ready}
          onClick={() => download(content, filename + ".lrc")}><Download />Скачать LRC</button>
        <CopyButton value={report.ready ? content : ""}>Копировать LRC</CopyButton>
        {!report.ready && <button className="pm-btn" type="button"
          onClick={() => download(content, filename + "-draft.txt")}>Сохранить черновик TXT</button>}
      </div>
      <details>
        <summary className="cursor-pointer">Предпросмотр файла</summary>
        <textarea readOnly value={content} rows={6} aria-label="Предпросмотр LRC" className="mt-2" />
      </details>
      <p className="pm-note">Файл сохранится на вашем устройстве. Для публикации синхронного текста на площадках отдельно проверьте требования дистрибьютора.</p>
    </div>}
  </div>
}
