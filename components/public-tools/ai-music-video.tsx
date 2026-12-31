"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { STORY_VIDEO_HEIGHT, STORY_VIDEO_WIDTH } from "@/lib/story-video-theme"
import { planClip } from "@/lib/public-tools/clip-analysis"
import { clipExtension, maxVideoSeconds, playClip, readClipSource, type ClipSource } from "@/lib/public-tools/clip-player"
import { drawClip, palettes, worlds } from "@/lib/public-tools/clip-scenes"

const sizes = [
  { title: "9:16 • Вертикальный", width: STORY_VIDEO_WIDTH, height: STORY_VIDEO_HEIGHT },
  { title: "16:9 • Горизонтальный", width: STORY_VIDEO_HEIGHT, height: STORY_VIDEO_WIDTH },
  { title: "1:1 • Квадрат", width: STORY_VIDEO_WIDTH, height: STORY_VIDEO_WIDTH },
]

function seconds(value: string) {
  return /^\d+([.,]\d+)?$/.test(value.trim()) ? Number(value.replace(",", ".")) : NaN
}

function time(value: number) {
  return Math.floor(value / 60) + ":" + String(Math.floor(value % 60)).padStart(2, "0")
}

export default function AiMusicVideo() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const controller = useRef<AbortController | null>(null)
  const [status, setStatus] = useState<"idle" | "loading" | "preview" | "record">("idle")
  const [error, setError] = useState("")
  const [ext, setExt] = useState<string>()
  const [download, setDownload] = useState("")
  const [source, setSource] = useState<ClipSource>()
  const [segment, setSegment] = useState({ from: "0", duration: "15" })
  const [title, setTitle] = useState("")
  const [artist, setArtist] = useState("")
  const [pace, setPace] = useState(4)
  const [ratio, setRatio] = useState(0)
  const [palette, setPalette] = useState(0)
  const [cursor, setCursor] = useState(0)
  const [edits, setEdits] = useState<Record<number, number>>({})

  const total = source ? Math.floor(source.buffer.duration * 1000) / 1000 : 0
  const start = seconds(segment.from)
  const length = seconds(segment.duration)
  const valid = start >= 0 && length >= 1 && length <= maxVideoSeconds && start + length <= total + 1e-8
  const design = useMemo(() => ({
    title: title.trim(), artist: artist.trim(), palette, start: valid ? start : 0, length: valid ? length : 15,
  }), [title, artist, palette, start, length, valid])
  const automatic = useMemo(() => source && valid ? planClip(source.analysis, start, length, pace) : [],
    [source, valid, start, length, pace])
  const scenes = useMemo(() => automatic.map((s, i) => edits[i] >= 0 ? { ...s, visual: edits[i] } : s),
    [automatic, edits])
  const { width, height } = sizes[ratio]
  const busy = status !== "idle"
  const playing = status === "preview" || status === "record"
  const current = scenes.findIndex((s, i) => s.end > cursor || i === scenes.length - 1)

  useEffect(() => {
    setExt(clipExtension())
    return () => controller.current?.abort()
  }, [])
  useEffect(() => {
    if (!playing && canvas.current) drawClip(canvas.current, design, source?.analysis, scenes, cursor)
  }, [playing, design, source, scenes, cursor, ratio])
  useEffect(() => {
    setDownload("")
  }, [design, scenes, ratio])
  useEffect(() => () => {
    if (download) URL.revokeObjectURL(download)
  }, [download])

  function resetMontage() {
    setEdits({})
    setCursor(0)
  }

  async function load(file?: File) {
    if (!file || busy) return
    setSource(undefined)
    resetMontage()
    setStatus("loading")
    setError("")
    try {
      const track = await readClipSource(file)
      setSource(track)
      setSegment({ from: "0", duration: String(Math.min(15, Math.floor(track.buffer.duration * 1000) / 1000)) })
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось открыть аудио.")
    } finally {
      setStatus("idle")
    }
  }

  async function play(record: boolean) {
    if (!source || !valid || !canvas.current || busy) return
    const { signal } = controller.current = new AbortController()
    setStatus(record ? "record" : "preview")
    setError("")
    if (record) setCursor(0)
    try {
      const result = await playClip({
        canvas: canvas.current, source, design, scenes, record, signal,
        seek: cursor >= length - 0.05 ? 0 : cursor, onProgress: setCursor,
      })
      if (result && !signal.aborted) setDownload(URL.createObjectURL(result))
      if (!signal.aborted || record) setCursor(0)
    } catch (e) {
      setError(e instanceof Error && !(e instanceof DOMException) ? e.message :
        "Не удалось запустить клип. Проверьте поддержку записи видео в браузере.")
    } finally {
      setStatus("idle")
      controller.current = null
    }
  }

  return <div className={"pm-grid pm-video" + (!source ? " pm-video-empty" : "")}>
    <fieldset className="pm-box pm-stack min-w-0" disabled={busy}>
      <h2>Аудиофайл</h2>
      <label className="pm-drop" onDragOver={e => e.preventDefault()} onDrop={e => {
        e.preventDefault()
        void load(e.dataTransfer.files[0])
      }}>
        <strong>{source ? "Заменить песню" : "Перетащите песню или выберите файл"}</strong>
        {source && <span className="pm-note break-all">{source.name}</span>}
        <span className="pm-note">MP3, WAV, FLAC, M4A или Ogg. До 80 МБ и 10 минут.</span>
        <input type="file" className="sr-only" accept=".mp3,.wav,.m4a,.flac,.ogg" aria-label="Выбрать песню для клипа" onChange={e => {
          void load(e.target.files?.[0])
          e.target.value = ""
        }} />
      </label>
      {status === "loading" && <p role="status">Анализируем звук и собираем сцены…</p>}
      {!source && error && <p className="pm-error" role="alert">{error}</p>}
      {source && <>
        <div className="pm-actions">
          <span className="pm-note">Трек • {total} с</span>
          {total <= maxVideoSeconds && <button className="pm-btn" type="button" onClick={() => {
            setSegment({ from: "0", duration: String(total) })
            resetMontage()
          }}>Весь трек</button>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="pm-field">Начало, с
            <input inputMode="decimal" value={segment.from} onChange={e => {
              setSegment({ ...segment, from: e.target.value })
              resetMontage()
            }} />
          </label>
          <label className="pm-field">Длина, с
            <input inputMode="decimal" value={segment.duration} onChange={e => {
              setSegment({ ...segment, duration: e.target.value })
              resetMontage()
            }} />
          </label>
        </div>
        {!valid && <p className="pm-error" role="alert">Выберите от 1 до 300 секунд внутри трека.</p>}
      </>}
    </fieldset>
    <fieldset className="pm-box pm-stack pm-video-settings" disabled={busy}>
      <h2>Оформление клипа</h2>
      <label className="pm-field">Формат
        <select value={ratio} onChange={e => setRatio(Number(e.target.value))}>
          {sizes.map((size, i) => <option key={i} value={i}>{size.title}</option>)}
        </select>
      </label>
      <label className="pm-field">Палитра
        <select value={palette} onChange={e => setPalette(Number(e.target.value))}>
          {palettes.map((p, i) => <option key={i} value={i}>{p.title}</option>)}
        </select>
      </label>
      <label className="pm-field">Смена сцен
        <select value={pace} onChange={e => { setPace(Number(e.target.value)); resetMontage() }}>
          <option value="2">Частая • около 2 с</option>
          <option value="4">Умеренная • около 4 с</option>
          <option value="6">Плавная • около 6 с</option>
        </select>
      </label>
      <label className="pm-field">Название песни
        <input placeholder="Необязательно" maxLength={54} value={title} onChange={e => setTitle(e.target.value)} />
      </label>
      <label className="pm-field">Имя артиста
        <input placeholder="Необязательно" maxLength={48} value={artist} onChange={e => setArtist(e.target.value)} />
      </label>
    </fieldset>
    <section className="pm-box pm-stack min-w-0">
      <h2>Предпросмотр клипа</h2>
      <p className="pm-note">Нейросеть Кохонена учится на вашем треке. По тембру и громкости она помогает выбрать абстрактные сцены и моменты переходов. Запись остаётся на устройстве.</p>
      <canvas ref={canvas} width={width} height={height} aria-label="Предпросмотр клипа"
        className="mx-auto block h-auto w-full rounded-2xl" style={{ maxWidth: 420 * width / height }} />
      {source && valid && <div className="pm-stack">
        <div className="flex items-center justify-between gap-2 text-sm tabular-nums">
          <span>{time(cursor)} / {time(length)}</span>
          <span>{worlds[scenes[current].visual]} • {current + 1}/{scenes.length}</span>
        </div>
        <input className="w-full" type="range" min={0} max={length} step="0.01" value={cursor} disabled={busy}
          aria-label="Позиция в клипе" onChange={e => setCursor(Number(e.target.value))} />
        <div className="flex items-center gap-2">
          <button type="button" className="pm-btn pm-icon" aria-label="Предыдущая сцена" disabled={busy || current <= 0}
            onClick={() => setCursor(scenes[current - 1].start + 0.3)}>‹</button>
          <select className="min-w-0 flex-1" aria-label="Заменить текущую сцену" value={edits[current] ?? -1}
            disabled={busy} onChange={e => setEdits({ ...edits, [current]: Number(e.target.value) })}>
            <option value="-1">ИИ • {worlds[automatic[current].visual]}</option>
            {worlds.map((world, i) => <option key={i} value={i}>{world}</option>)}
          </select>
          <button type="button" className="pm-btn pm-icon" aria-label="Следующая сцена" disabled={busy || current + 1 === scenes.length}
            onClick={() => setCursor(scenes[current + 1].start + 0.3)}>›</button>
        </div>
        {Object.values(edits).some(edit => edit >= 0) && <p className="pm-note">Если поменять фрагмент или темп смены сцен, нейросеть соберёт монтаж заново.</p>}
      </div>}
      <div className="pm-actions">
        {playing ? <button className="pm-btn" type="button" onClick={() => controller.current?.abort()}>
          {status === "record" ? "Отменить экспорт" : "Пауза"}
        </button> : <>
          <button type="button" className="pm-btn" disabled={!valid || busy} onClick={() => void play(false)}>
            {cursor > 0 && cursor < length ? "Продолжить" : "Предпросмотр"}
          </button>
          <button type="button" className="pm-btn pm-primary" disabled={!valid || busy || !ext} onClick={() => void play(true)}>
            Создать клип{ext && " • " + ext.toUpperCase()}
          </button>
        </>}
      </div>
      {status === "record" && <p role="status" className="pm-note">Запись {Math.round(cursor / length * 100)}%. Не переключайте вкладку до завершения.</p>}
      {source && error && <p className="pm-error" role="alert">{error}</p>}
      {ext === "" ? <p className="pm-error">В этом браузере доступен только просмотр. Для экспорта нужен браузер с поддержкой записи видео из Canvas.</p> :
        <p className="pm-note">{width} × {height} • До 5 минут. Экспорт идёт в реальном времени. Во время записи звук слышен только в готовом видео.</p>}
      {download && !playing && <a className="pm-btn pm-primary" download={"clip." + ext} href={download}>Скачать клип</a>}
    </section>
  </div>
}
