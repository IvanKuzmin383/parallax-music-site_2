"use client"

import { useEffect, useReducer, useRef, useState, type CSSProperties } from "react"
import { ArrowDownToLine, AudioLines, CirclePlay, FolderPlus, Pause, Play, Redo2, SkipBack, Undo2, Upload, WandSparkles } from "lucide-react"
import { activeStems, makeStem, recommendMaster, roleNames, type Stem } from "@/lib/public-tools/stem-engine"
import { exportMix, importStems, maxStems } from "@/lib/public-tools/stem-media"
import { autoBalance, mixerHistory, prepareSession, soundCheck, type Mix } from "@/lib/public-tools/stem-session"
import { offerMaster } from "@/lib/public-tools/stem-transfer"
import { Console } from "./stem-console"
import { Peaks, timecode, useTransport } from "./stem-monitor"
import css from "./stem-mixer.module.css"

const empty: Mix = { tracks: [], master: recommendMaster([]) }
const colors = ["#ff758d", "#8acbff", "#ffbe7b", "#65dfc0", "#caabff", "#f0e78b"]
const formats = {
  wav24: "Микс WAV · 24 бита",
  wav16: "Микс WAV · 16 бит",
  zip: "Дорожки ZIP · 32 бита float",
}
type Format = keyof typeof formats

function Download({ file }: { file: File }) {
  const [url, setUrl] = useState("")
  const [send, setSend] = useState("")
  useEffect(() => {
    const link = URL.createObjectURL(file)
    setUrl(link)
    let share: ReturnType<typeof offerMaster> | undefined
    if (file.type === "audio/wav" && file.size <= 80 * 1024 ** 2) {
      try {
        share = offerMaster(file)
        setSend(share.link)
      } catch { /* The download still works when tabs cannot exchange data. */ }
    }
    return () => { URL.revokeObjectURL(link); share?.close() }
  }, [file])

  return <div className="pm-stack">
    <div className="pm-actions">
      {url && <a className="pm-btn pm-primary" href={url} download={file.name}>
        <ArrowDownToLine size={18} aria-hidden />Скачать {file.name}
      </a>}
      {send && <a className="pm-btn" href={send} target="_blank" rel="noopener noreferrer">Проверить перед релизом</a>}
      <span className="pm-note">{(file.size / 1024 ** 2).toFixed(1)} МиБ</span>
    </div>
    {file.type === "audio/wav" && file.size > 80 * 1024 ** 2 &&
      <p className="pm-note">Для выпуска в Parallax Music нужен файл до 80 МиБ. Попробуйте WAV 16 бит или сократите запись.</p>}
  </div>
}

export default function StemMixer() {
  const [history, dispatch] = useReducer(mixerHistory, { current: empty, undo: [], redo: [] })
  const { current } = history
  const { tracks, master } = current
  const [selected, select] = useState("")
  const [demo, setDemo] = useState(false)
  const [format, setFormat] = useState<Format>("wav24")
  const [download, setDownload] = useState<File>()
  const [progress, setProgress] = useState("")
  const [issues, setIssues] = useState<string[]>([])
  const [drag, setDrag] = useState(false)
  const [error, setError] = useState("")
  const job = useRef<AbortController | null>(null)
  const count = useRef(0)
  const player = useTransport(current, setError)
  const track = tracks.find((t) => t.id === selected) ?? tracks[0]
  const audible = activeStems(tracks)
  const busy = Boolean(progress)
  const percent = player.duration ? 100 * player.position / player.duration : 0
  useEffect(() => () => job.current?.abort(), [])
  useEffect(() => {
    if (busy || !track) return
    function onKey(e: KeyboardEvent) {
      if (e.code !== "Space" || e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.defaultPrevented) return
      if (e.target instanceof Element && e.target.closest("a,button,input,textarea,select,summary,[contenteditable=true]")) return
      e.preventDefault()
      player.toggle()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [player, busy, track])

  function change(mix: Mix, group?: string) {
    setDownload(undefined)
    dispatch({ type: "change", mix, group, at: performance.now() })
  }

  function edit(t: Stem, patch: Partial<Stem>, group?: string) {
    change({ master, tracks: tracks.map((other) => other.id === t.id ? { ...other, ...patch } : other) }, group)
  }

  function setSession(next: Stem[], isDemo: boolean, focus?: string, keepMaster = false) {
    player.pause(0)
    setDemo(isDemo)
    setError("")
    setIssues([])
    select(focus ?? next[0]?.id ?? "")
    setDownload(undefined)
    dispatch({ type: "replace", mix: { tracks: next, master: keepMaster ? master : recommendMaster(next) } })
    player.setProcessed(true)
  }

  async function run(status: string, operation: (signal: AbortSignal) => Promise<void>) {
    if (job.current) return
    const controller = new AbortController()
    job.current = controller
    player.pause()
    setError("")
    setProgress(status)
    try {
      await operation(controller.signal)
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Не удалось обработать дорожки.")
    } finally {
      setProgress("")
      job.current = null
    }
  }

  function load(files: File[]) {
    if (!files.length) return
    void run("Читаем файлы", async (signal) => {
      const existing = demo ? [] : tracks
      const result = await importStems(files, existing.map((t) => t.audio), setProgress, signal)
      signal.throwIfAborted()
      if (!result.items.length) {
        setIssues(result.issues.length ? result.issues : ["Подходящих файлов нет."])
        return
      }
      const added: Stem[] = []
      for (const { name, audio } of result.items) {
        setProgress("Анализируем " + name)
        await new Promise((resolve) => setTimeout(resolve, 0))
        signal.throwIfAborted()
        added.push(makeStem("channel-" + ++count.current, name, audio))
      }
      const { prepared, issues: notes } = prepareSession(existing, added)
      setSession(prepared, false, added.find((t) => t.role === "other")?.id ?? added[0].id, existing.length > 0)
      setIssues([...result.issues, ...notes])
    })
  }

  function renderFile() {
    void run("Готовим экспорт", async (signal) => {
      const blob = await exportMix(tracks, master, format, setProgress, signal)
      signal.throwIfAborted()
      const zip = format === "zip"
      setDownload(new File([blob], zip ? "Parallax-stems.zip" : "Parallax-mix-" + format.slice(3) + ".wav",
        { type: zip ? "application/zip" : "audio/wav" }))
    })
  }

  return <div className="pm-stack" onDragOver={(event) => {
    event.preventDefault()
    if (!busy) setDrag(true)
  }} onDragLeave={(e) => {
    if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDrag(false)
  }} onDrop={(event) => {
    event.preventDefault()
    setDrag(false)
    if (!busy) load(Array.from(event.dataTransfer.files))
  }}>
    <div className={track ? css.head : css.welcome}>
      <label className={(track ? "pm-btn " : "pm-drop ") + css.upload} data-over={drag}>
        <input type="file" className="sr-only" multiple accept="audio/*,.wav,.mp3,.flac,.ogg,.m4a,.zip"
          disabled={busy} onChange={(e) => { load(Array.from(e.target.files ?? [])); e.target.value = "" }} />
        {track ? <FolderPlus size={19} aria-hidden /> : <Upload size={30} aria-hidden />}
        <strong>{track ? demo ? "Загрузить свои стемы" : "Добавить дорожки" : "Выбрать файлы или перетащить ZIP"}</strong>
        {!track && <span className="pm-note">WAV, MP3, FLAC и другие аудиоформаты браузера</span>}
      </label>
      {!track ? <div className={css.example}>
        <AudioLines aria-hidden size={32} />
        <h2>Как это звучит?</h2>
        <p>Послушайте обработку на четырёх тестовых дорожках.</p>
        <button type="button" className="pm-btn" disabled={busy} onClick={() => {
          try { setSession(soundCheck(), true) } catch { setError("В этом браузере не удалось создать пример.") }
        }}><CirclePlay size={18} aria-hidden />Открыть демо</button>
      </div> : <div className="pm-actions">
        <span className="pm-note">{demo ? "Демо" : "Дорожки"} · {tracks.length} из {maxStems}</span>
        <button type="button" className="pm-btn" disabled={busy} onClick={() => {
          if (demo || window.confirm("Очистить микшер? Дорожки и настройки этой сессии будут удалены.")) setSession([], false)
        }}>Новая сессия</button>
      </div>}
    </div>
    {!track && <p className="pm-note">До {maxStems} дорожек, каждая до 8 минут и 192 МиБ. ZIP до 1 ГиБ. Аудио остаётся в этом браузере. На телефоне начните с двух дорожек.</p>}
    {!!issues.length && <div role="status" className={css.issues}>
      {issues.map((message, i) => <p key={i}>{message}</p>)}
      <button type="button" className="pm-btn" onClick={() => setIssues([])}>Понятно</button>
    </div>}
    {!track && error && <p className="pm-error" role="alert">{error}</p>}
    {!track && busy && <Progress message={progress} cancel={() => job.current?.abort()} />}
    {track && <>
      <fieldset disabled={busy} className={"pm-stack " + css.deck}>
        <div className={css.head}>
          <div className="pm-actions">
            <button type="button" className="pm-btn pm-primary" onClick={player.toggle} disabled={!audible.length && !player.playing}>
              {player.playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
              {player.playing ? "Пауза" : "Слушать"}
            </button>
            <button type="button" className="pm-btn pm-icon" aria-label="В начало" title="В начало" onClick={() => player.seek(0)}>
              <SkipBack size={16} aria-hidden />
            </button>
            <span className={css.time}>{timecode(player.position)} / {timecode(player.duration)}</span>
          </div>
          <div className="pm-actions">
            <button type="button" className="pm-btn" aria-pressed={!player.processed} onClick={() => player.setProcessed(false)}>Оригинал</button>
            <button type="button" className="pm-btn" aria-pressed={player.processed} onClick={() => player.setProcessed(true)}>Обработка</button>
            <label className={css.match}><input type="checkbox" checked={player.match} onChange={(e) => player.setMatch(e.target.checked)} />
              Сравнять громкость</label>
          </div>
        </div>
        <nav className={css.shortcuts} aria-label="Быстрые переходы в микшере" id="stem-tracks" data-long={tracks.length > 4}>
          <a href="#stem-effects">К эффектам</a>
          <a href="#stem-export">К экспорту</a>
        </nav>
        <div className={css.tracks} style={{ "--head": percent + "%" } as CSSProperties}>
          <input className={css.seek} type="range" min={0} max={player.duration} step={.01} aria-label="Позиция в миксе"
            value={player.position} aria-valuetext={timecode(player.position)} onChange={(e) => player.seek(e.currentTarget.valueAsNumber)} />
          {tracks.map((t, i) => <div key={t.id} className={css.track} data-focus={t.id === track.id} data-muted={!audible.includes(t)}
            style={{ "--tint": colors[i % colors.length] } as CSSProperties}>
            <button type="button" className={css.channel} onClick={() => select(t.id)} aria-pressed={t.id === track.id}
              title={t.name} aria-label={"Настроить " + t.name}>
              <span>{t.name}</span><small>{roleNames[t.role]} · {timecode(t.audio.duration)}</small>
            </button>
            <div className={css.gates}>
              <button type="button" aria-label={"Выключить " + t.name} title="Выключить" aria-pressed={t.mute}
                onClick={() => edit(t, { mute: !t.mute, solo: false })}>M</button>
              <button type="button" aria-label={"Соло " + t.name} title="Соло" aria-pressed={t.solo}
                onClick={() => edit(t, { solo: !t.solo, mute: false })}>S</button>
            </div>
            <button type="button" className={css.wave} aria-label={"Перейти к моменту на дорожке " + t.name}
              onClick={(event) => {
                select(t.id)
                const box = event.currentTarget.getBoundingClientRect()
                if (event.detail > 0) player.seek((event.clientX - box.left) / box.width * player.duration)
              }}>
              <span style={{ width: (100 * t.audio.duration / player.duration) + "%" }}><Peaks audio={t.audio} /></span>
            </button>
            <label className={css.level}>
              <input type="range" min={-48} max={12} step={.1} value={t.params.gain} aria-label={"Громкость " + t.name}
                onChange={(e) => edit(t, { params: { ...t.params, gain: e.currentTarget.valueAsNumber } }, t.id + ".gain")} />
              <span>{t.params.gain} дБ</span>
            </label>
          </div>)}
        </div>
        <div className={css.head}>
          <p className="pm-note">Нажмите на имя для настройки. M выключает звук, S оставляет соло.</p>
          <div className="pm-actions">
            <button type="button" className="pm-btn pm-icon" disabled={!history.undo.length} aria-label="Отменить правку" title="Отменить правку"
              onClick={() => { setDownload(undefined); dispatch({ type: "undo" }) }}><Undo2 size={17} aria-hidden /></button>
            <button type="button" className="pm-btn pm-icon" disabled={!history.redo.length} aria-label="Вернуть правку" title="Вернуть правку"
              onClick={() => { setDownload(undefined); dispatch({ type: "redo" }) }}><Redo2 size={17} aria-hidden /></button>
            <button type="button" className="pm-btn" onClick={() => { change(autoBalance(tracks)); player.setProcessed(true) }}>
              <WandSparkles size={16} aria-hidden />Автобаланс
            </button>
          </div>
        </div>
        {!audible.length && <p className="pm-error" role="status">Все дорожки выключены. Включите хотя бы одну.</p>}
        {!player.processed && <p className="pm-note">Сейчас звучат исходники. Чтобы услышать настройки, выберите «Обработка».</p>}
        <Console track={track} master={master} player={player} update={(patch, group) => edit(track, patch, group)}
          adjust={(key, value) => change({ tracks, master: { ...master, [key]: value } }, "master." + key)}
          resetMaster={() => change({ tracks, master: recommendMaster(tracks) })}
          remove={() => {
            if (window.confirm("Убрать «" + track.name + "» из микшера?")) {
              const next = tracks.filter((item) => item !== track)
              setSession(next, demo && next.length > 0, undefined, next.length > 0)
            }
          }} />
        <div className={css.export} id="stem-export">
          <div>
            <h2>Экспорт</h2>
            <p className="pm-note">Звучат {audible.length} из {tracks.length} · Стерео 44,1 кГц</p>
            <a className={css.back} href="#stem-tracks">К дорожкам</a>
          </div>
          <select aria-label="Формат экспорта" value={format} onChange={(e) => { setFormat(e.target.value as Format); setDownload(undefined) }}>
            {Object.entries(formats).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
          </select>
          <button type="button" className="pm-btn pm-primary" disabled={!audible.length} onClick={renderFile}>
            <ArrowDownToLine size={17} aria-hidden />Подготовить {format === "zip" ? "ZIP" : "WAV"}
          </button>
        </div>
        <p className="pm-note">{format === "zip"
          ? "В архив попадут отдельные WAV одинаковой длины с эффектами дорожек, без обработки мастера."
          : "В файл попадёт обработанный микс с мастерингом. Выравнивание громкости при сравнении на экспорт не влияет."} Учитываются M и S.</p>
      </fieldset>
      {busy && <Progress message={progress} cancel={() => job.current?.abort()} />}
      {error && <p className="pm-error" role="alert">{error}</p>}
      {download && <Download key={download.lastModified} file={download} />}
      <p className="pm-note">Рабочая сессия хранится в памяти вкладки. Скачайте результат до закрытия страницы.</p>
    </>}
  </div>
}

function Progress({ message, cancel }: { message: string; cancel: () => void }) {
  return <div className={css.progress}>
    <p role="status">{message}…</p>
    <button className="pm-btn" type="button" onClick={cancel}>Отменить</button>
  </div>
}
