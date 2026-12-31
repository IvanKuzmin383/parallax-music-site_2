"use client"

import Link from "next/link"
import { memo, useEffect, useMemo, useRef, useState } from "react"
import { ArrowUpRight, FileMusic, ImagePlus, Pause, Play, X } from "lucide-react"
import { trackGoal } from "@/lib/analytics"
import { playVisualizer, readVisualizerSource, type VisualizerSource } from "@/lib/public-tools/clip-player"
import { createVisualizerMeter } from "@/lib/public-tools/visualizer-audio"
import { createStudioAnalysis } from "@/lib/public-tools/studio/analysis"
import { loadVisualizerFonts } from "@/lib/public-tools/studio/lettering"
import {
  colors,
  defaultStyle,
  dimensions,
  originalModes,
  studioModes,
  visualModes,
  visualSizes,
  type LabelBoxes,
  type Point,
  type Ratio,
  type RenderSettings,
  type Role,
  type VisualMode,
} from "@/lib/public-tools/studio/types"
import {
  createVisualizerRenderer,
  minuteMark,
  readPicture,
  type Picture,
  type VisualDesign,
} from "@/lib/public-tools/visualizer-render"
import { WaveformSelection } from "@/lib/public-tools/waveform-selection"
import { ExportPanel } from "./visualizer-export"
import { LabelOverlay, LabelsPanel } from "./visualizer-labels"
import styles from "./music-visualizer.module.css"

const nextSteps = [
  ["/distribution", "Выпустить трек", "release"],
  ["/features/ai-covers", "Создать обложку", "cover"],
  ["/features/vertical-videos", "Заказать монтаж", "video"],
  ["/features/video-shots", "Сделать видеошот", "shot"],
  ["/prllx", "Создать смартлинк", "smartlink"],
  ["/promotion", "Продвигать релиз", "promo"],
]
const numeric = (v: string) => (/^\d+(?:[.,]\d+)?$/.test(v.trim()) ? Number(v.replace(",", ".")) : NaN)
const round = (n: number) => String(Math.round(n * 1000) / 1000)
const imageFormats = ".png,.jpg,.jpeg,.webp"

function FileSlot({
  label,
  file,
  accept,
  onFile,
  reset,
}: {
  label: string
  file?: string
  accept: string
  onFile: (file?: File) => void
  reset?: () => void
}) {
  const Icon = accept === imageFormats ? ImagePlus : FileMusic
  return (
    <div className={styles.file}>
      <label
        className="pm-drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          onFile(e.dataTransfer.files[0])
        }}
      >
        <Icon aria-hidden size={19} />
        <span>
          {label}
          {file && <small title={file}>{file}</small>}
        </span>
        <input
          className="sr-only"
          type="file"
          accept={accept}
          aria-label={label}
          onChange={(e) => {
            onFile(e.target.files?.[0])
            e.target.value = ""
          }}
        />
      </label>
      {file && reset && (
        <button className="pm-btn pm-icon" type="button" aria-label={"Убрать файл " + file} onClick={reset}>
          <X />
        </button>
      )}
    </div>
  )
}

// Each card retains a single still in its canvas. Hidden cards have no render loop.
type CatalogSample = {
  design: VisualDesign
  meter?: ReturnType<typeof createVisualizerMeter>
  studio?: ReturnType<typeof createStudioAnalysis>
}
const Thumbnail = memo(function Thumbnail({ id, sample }: { id: VisualMode; sample: CatalogSample }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const node = ref.current!
    let done = false
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      requestAnimationFrame(() => {
        if (done) return
        const { design, meter, studio } = sample
        createVisualizerRenderer(node, { ...design, mode: id }, meter, studio)(design.length * 0.32, design.start)
      })
    })
    observer.observe(node)
    return () => {
      done = true
      observer.disconnect()
    }
  }, [sample, id])
  return <canvas ref={ref} width={288} height={162} aria-hidden />
})

function savedPositionsKey(mode: VisualMode, ratio: Ratio, role: Role) {
  return [mode, ratio, role].join("/")
}

const initial = { title: defaultStyle, artist: defaultStyle }
export default function MusicVisualizer() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef<ReturnType<typeof createVisualizerRenderer> | null>(null)
  const controller = useRef<AbortController | null>(null)
  const [status, setStatus] = useState<"idle" | "loading" | "preview">("idle")
  const [error, setError] = useState("")
  const [ready, setReady] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [track, setTrack] = useState<VisualizerSource>()
  const [cover, setCover] = useState<Picture>()
  const [logo, setLogo] = useState<Picture>()
  const [files, setFiles] = useState<Partial<Record<"audio" | "cover" | "logo", File>>>({})
  const [focus, setFocus] = useState(0.5)
  const [segment, setSegment] = useState(["0", "0"])
  const [cursor, setCursor] = useState(0)
  const [title, setTitle] = useState("")
  const [artist, setArtist] = useState("")
  const [ratio, setRatio] = useState<Ratio>("1:1")
  const [fullHD, setFullHD] = useState(true)
  const [circleFit, setCircleFit] = useState<RenderSettings["circleFit"]>("fit")
  const [mode, setMode] = useState<VisualMode>("ring")
  const [tint, setTint] = useState("")
  const [timer, setTimer] = useState(true)
  const [gain, setGain] = useState(1)
  const [role, setRole] = useState<Role>("title")
  const [boxes, setBoxes] = useState<LabelBoxes>({})
  const [labels, setLabels] = useState(initial)
  const [positions, setPositions] = useState<Record<string, Point | undefined>>({})
  const color = tint || cover?.accent || colors[0]
  const { width, height } = dimensions(ratio, fullHD)
  const playing = status === "preview"
  const total = track ? Math.floor(track.buffer.duration * 1000) / 1000 : 0
  const from = numeric(segment[0]),
    to = numeric(segment[1])
  const valid = from >= 0 && to <= total && to - from >= 1 - 1e-8
  const start = valid ? from : 0
  const length = valid ? to - from : total || 180
  const meter = useMemo(() => {
    if (!track) return
    // At either trim point the FFT must not pick up sound outside the exported file.
    const { buffer } = track
    const { sampleRate, numberOfChannels } = buffer
    const first = Math.round(start * sampleRate)
    const count = Math.round(length * sampleRate)
    const measure = createVisualizerMeter({
      sampleRate,
      numberOfChannels,
      length: count,
      getChannelData: (channel) => buffer.getChannelData(channel).subarray(first, first + count),
    })
    return (at: number) => measure(at - start)
  }, [track, start, length])
  const analysis = useMemo(() => track && createStudioAnalysis(track.buffer, start, length), [track, start, length])
  const config = useMemo<RenderSettings>(
    () => ({
      mode,
      ratio,
      fullHD,
      focus,
      gain,
      color,
      timer,
      start,
      length,
      circleFit,
      title: !track && !title ? "За горизонтом" : title.trim(),
      artist: !track && !artist ? "Parallax Music" : artist.trim(),
      captions: {
        title: { ...labels.title, position: positions[savedPositionsKey(mode, ratio, "title")] },
        artist: { ...labels.artist, position: positions[savedPositionsKey(mode, ratio, "artist")] },
      },
    }),
    [track, mode, ratio, fullHD, focus, gain, color, timer, start, length, circleFit, title, artist, positions, labels]
  )
  const sample = useMemo<CatalogSample>(() => {
    // Sample one instant for the entire catalogue. Never run 22 FFTs on scroll.
    const classic = meter?.(start + length * 0.32)
    const studio = analysis?.(length * 0.32)
    return {
      meter: classic && (() => classic),
      studio: studio && (() => studio),
      design: {
        mode: "ring",
        cover,
        logo,
        focus,
        gain,
        color,
        timer,
        ratio: "16:9",
        fullHD: false,
        start,
        length,
        circleFit,
        captions: labels,
        title: config.title,
        artist: config.artist,
      },
    }
  }, [
    meter,
    analysis,
    start,
    length,
    cover,
    logo,
    focus,
    gain,
    color,
    timer,
    circleFit,
    labels,
    config.title,
    config.artist,
  ])

  useEffect(() => {
    canvas.current?.getContext("2d", { alpha: false })
    loadVisualizerFonts()
      .then(() => setLoaded(true))
      .catch(() => setError("Не загрузились шрифты. Обновите страницу."))
    return () => controller.current?.abort()
  }, [])
  useEffect(() => {
    if (!canvas.current || !loaded) return
    drawing.current = createVisualizerRenderer(canvas.current, { ...config, cover, logo }, meter, analysis)
    return () => {
      drawing.current = null
    }
  }, [loaded, config, cover, logo, meter, analysis])
  useEffect(() => {
    if (!drawing.current) return
    const next = drawing.current(track ? cursor : 48, start)
    setBoxes((previous) => {
      if (previous === next) return previous
      return JSON.stringify(previous) === JSON.stringify(next) ? previous : next
    })
  }, [loaded, config, track, cover, logo, cursor, start])

  function move(field: Role, position?: Point) {
    setPositions((old) => ({ ...old, [savedPositionsKey(mode, ratio, field)]: position }))
  }
  function select(a: string, b: string) {
    setSegment([a, b])
    setCursor(0)
  }

  async function load(kind: "track" | "cover" | "logo", file?: File) {
    if (!file || status !== "idle") return
    setStatus("loading")
    setError("")
    try {
      if (kind === "track") {
        const next = await readVisualizerSource(file)
        setTrack(next)
        select("0", String(Math.floor(next.buffer.duration * 1000) / 1000))
      } else if (kind === "cover") {
        setCover(await readPicture(file, 2048))
        setFocus(0.5)
        setTint("")
      } else setLogo(await readPicture(file, 600))
      setFiles(previous => ({ ...previous, [kind === "track" ? "audio" : kind]: file }))
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось открыть файл.")
    } finally {
      setStatus("idle")
    }
  }

  async function play() {
    if (playing) return controller.current?.abort()
    if (!track || !valid || !canvas.current || status !== "idle" || !loaded) return
    const { signal } = (controller.current = new AbortController())
    setStatus("preview")
    setError("")
    try {
      await playVisualizer({
        canvas: canvas.current,
        buffer: track.buffer,
        start,
        length,
        record: false,
        signal,
        seek: cursor >= length - 0.025 ? 0 : cursor,
        onProgress: setCursor,
        draw: (time) => setCursor(time),
      })
      if (!signal.aborted) setCursor(0)
    } catch {
      setError("Не удалось запустить просмотр. Попробуйте открыть файл ещё раз.")
    } finally {
      setStatus("idle")
      controller.current = null
    }
  }

  const changePicture = cover && cover.image.width !== cover.image.height
  const circle = mode === "studio:halo" || mode === "studio:pulseRing"
  const editable = loaded && status !== "loading"
  const controls = { role, select: setRole, move }
  function choose(id: VisualMode) {
    setMode(id)
    const monitor = canvas.current?.closest("section")
    if (!monitor) return
    const bounds = monitor.getBoundingClientRect()
    // A scrollable catalogue can move the page beneath the fixed navigation.
    if (bounds.top < 72 || bounds.bottom > window.innerHeight) {
      monitor.scrollIntoView({ block: "start", behavior: "instant" })
    }
  }
  return (
    <div className={styles.editor}>
      <section className={styles.catalog} aria-label="Шаблоны">
        {(
          [
            ["Шаблоны", originalModes],
            ["Студия", studioModes],
          ] as const
        ).map(([name, modes]) => (
          <div key={name} className={styles.group}>
            <h3>
              {name}
              <span>{Object.keys(modes).length}</span>
            </h3>
            <div className={styles.modes}>
              {(Object.keys(modes) as VisualMode[]).map((id) => (
                <button type="button" key={id} aria-pressed={mode === id} onClick={() => choose(id)}>
                  {loaded && <Thumbnail id={id} sample={sample} />}
                  <span>{visualModes[id]}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
      <section className={"pm-box " + styles.monitor} aria-label="Предпросмотр">
        <div className={styles.heading}>
          <h2>{visualModes[mode]}</h2>
          <div className={styles.formats} role="group" aria-label="Пропорции кадра">
            {visualSizes.map(([label, w, h]) => (
              <button
                key={label}
                type="button"
                className="pm-btn"
                aria-pressed={label === ratio}
                onClick={() => setRatio(label)}
              >
                <span
                  aria-hidden
                  style={{
                    width: Math.round((14 * w) / Math.max(w, h)),
                    height: Math.round((14 * h) / Math.max(w, h)),
                  }}
                />
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.stage}>
          <div
            className={styles.frame}
            style={{
              aspectRatio: width + " / " + height,
              width: "min(100%, calc(var(--frame-max) * " + width / height + "))",
            }}
          >
            <canvas
              className={styles.screen}
              ref={canvas}
              width={width}
              height={height}
              onClick={() => void play()}
              aria-label={"Видео, " + visualModes[mode] + ", " + ratio}
            />
            <LabelOverlay {...controls} key={mode + ratio} boxes={boxes} width={width} height={height} />
          </div>
        </div>
        <div className={styles.row}>
          <span className="pm-note">
            {width} × {height} · 30 кадр/с
          </span>
          <span className="pm-note">
            {track ? minuteMark(start) + " - " + minuteMark(start + length) : "Пример оформления"}
          </span>
        </div>
        <div className={styles.seek}>
          <button
            className="pm-btn pm-icon"
            type="button"
            disabled={!valid || !editable}
            onClick={() => void play()}
            aria-label={playing ? "Пауза" : cursor > 0 && cursor < length ? "Продолжить" : "Смотреть"}
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <span>{minuteMark(cursor)}</span>
          <input
            type="range"
            min={0}
            max={length}
            step=".01"
            value={cursor}
            aria-label="Позиция в видео"
            disabled={!editable || !valid}
            onChange={(e) => {
              controller.current?.abort()
              setCursor(Number(e.target.value))
            }}
          />
          <span>{minuteMark(track ? length : 0)}</span>
        </div>
        {error && (
          <p role="alert" className="pm-error">
            {error}
          </p>
        )}
      </section>
      <div className={styles.sidebar}>
        <div className={styles.settings}>
          <section className={"pm-stack " + styles.section}>
            <h3>Релиз</h3>
            <fieldset className="pm-stack" disabled={status !== "idle"}>
              <div className={styles.pair}>
                <FileSlot
                  label={track ? "Заменить трек" : "Выбрать трек"}
                  file={track?.name}
                  accept=".mp3,.wav,.flac,.m4a,.ogg"
                  onFile={(file) => void load("track", file)}
                />
                <FileSlot
                  label={cover ? "Сменить фото" : "Добавить обложку"}
                  file={cover?.name}
                  accept={imageFormats}
                  onFile={(file) => void load("cover", file)}
                  reset={() => {
                    setCover(undefined)
                    setFiles(previous => ({ ...previous, cover: undefined }))
                  }}
                />
              </div>
              <FileSlot
                label="Логотип"
                file={logo?.name}
                accept={imageFormats}
                onFile={(file) => void load("logo", file)}
                reset={() => {
                  setLogo(undefined)
                  setFiles(previous => ({ ...previous, logo: undefined }))
                }}
              />
            </fieldset>
            <p className="pm-note">MP3, WAV, FLAC, M4A, Ogg до 80 МБ и 10 минут. JPG, PNG, WebP до 20 МБ.</p>
            {status === "loading" && <p role="status">Открываем файл…</p>}
            <div className={styles.pair}>
              <label className="pm-field">
                Название трека
                <input
                  placeholder="Необязательно"
                  maxLength={70}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label className="pm-field">
                Артист
                <input
                  placeholder="Имя или группа"
                  maxLength={60}
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                />
              </label>
            </div>
          </section>
          <fieldset className={"pm-stack " + styles.section} disabled={status !== "idle"}>
            {track ? (
              <>
                <div className="pm-actions">
                  <h3 className="mr-auto">Фрагмент</h3>
                  <button
                    type="button"
                    className="pm-btn"
                    aria-pressed={from === 0 && to === total}
                    onClick={() => select("0", String(total))}
                  >
                    Весь трек
                  </button>
                  {total > 15 && (
                    <button
                      type="button"
                      className="pm-btn"
                      onClick={() => {
                        const a = Math.min(start, total - 15)
                        select(round(a), round(a + 15))
                      }}
                    >
                      15 с
                    </button>
                  )}
                </div>
                <div className={styles.waveform}>
                  <WaveformSelection
                    audio={track.buffer}
                    duration={total}
                    start={start}
                    end={start + length}
                    position={start + cursor}
                    select={(a, b) => select(round(a), round(b))}
                  />
                </div>
                <div className={styles.pair}>
                  {["От, с", "До, с"].map((text, i) => (
                    <label key={text} className="pm-field">
                      {text}
                      <input
                        inputMode="decimal"
                        value={segment[i]}
                        onChange={(e) => (i ? select(segment[0], e.target.value) : select(e.target.value, segment[1]))}
                      />
                    </label>
                  ))}
                </div>
                {!valid && (
                  <p role="alert" className="pm-error">
                    Выберите хотя бы секунду в пределах записи (0 - {total} с).
                  </p>
                )}
              </>
            ) : (
              <>
                <h3>Фрагмент</h3>
                <p className="pm-note">Добавьте трек, чтобы выбрать отрывок на волне.</p>
              </>
            )}
          </fieldset>
          <section className={"pm-stack " + styles.section}>
            <h3>Оформление</h3>
            {circle && (
              <label className="pm-field">
                Обложка в круге
                <select value={circleFit} onChange={(e) => setCircleFit(e.target.value as "fit" | "crop")}>
                  <option value="fit">Вписать целиком</option>
                  <option value="crop">Обрезать по кругу</option>
                </select>
              </label>
            )}
            {changePicture && !(circle && circleFit === "fit") && (
              <label className="pm-field">
                Положение фото в квадрате
                <input
                  type="range"
                  min={0}
                  max={1}
                  step=".01"
                  value={focus}
                  onChange={(e) => setFocus(Number(e.target.value))}
                />
              </label>
            )}
            <div className={styles.swatches} role="group" aria-label="Цвет эффекта">
              {colors.map((hex) => (
                <button
                  type="button"
                  key={hex}
                  style={{ backgroundColor: hex }}
                  aria-label={"Цвет " + hex}
                  aria-pressed={color === hex}
                  onClick={() => setTint(hex)}
                />
              ))}
              <input type="color" value={color} aria-label="Свой цвет" onChange={(e) => setTint(e.target.value)} />
              {cover && (
                <button className={styles.auto} type="button" aria-pressed={!tint} onClick={() => setTint("")}>
                  Из обложки
                </button>
              )}
            </div>
            {mode !== "still" && (
              <label className={styles.gain}>
                Чувствительность
                <input
                  type="range"
                  min=".25"
                  max="2"
                  step=".05"
                  value={gain}
                  onChange={(e) => setGain(Number(e.target.value))}
                />
                <span>{Math.round(gain * 100)}%</span>
              </label>
            )}
            <label className="pm-actions">
              <input type="checkbox" checked={timer} onChange={(e) => setTimer(e.target.checked)} />
              Таймер и прогресс
            </label>
            {ratio !== "1:1" && (
              <label className="pm-field">
                Разрешение
                <select value={fullHD ? "full" : "native"} onChange={(e) => setFullHD(e.target.value === "full")}>
                  {[true, false].map((hd) => {
                    const dims = dimensions(ratio, hd)
                    const id = hd ? "full" : "native"
                    return (
                      <option key={id} value={id}>
                        {dims.width} × {dims.height}
                        {hd && " · Full HD"}
                      </option>
                    )
                  })}
                </select>
              </label>
            )}
          </section>
          <LabelsPanel
            {...controls}
            captions={config.captions}
            change={(style) => setLabels((old) => ({ ...old, [role]: { ...old[role], ...style } }))}
            toggle={(visible) =>
              setLabels((old) => ({ title: { ...old.title, visible }, artist: { ...old.artist, visible } }))
            }
            reset={() => {
              setLabels(initial)
              setPositions({})
            }}
          />
        </div>
        <ExportPanel config={config} files={files} disabled={!editable || !valid} onReady={setReady} />
      </div>
      {ready && (
        <nav aria-label="После экспорта" className={styles.next}>
          {nextSteps.map(([href, label, variant]) => (
            <Link
              key={href}
              href={href}
              onClick={() => trackGoal("cta_features_click", { location: "visualizer_download", variant })}
            >
              {label}
              <ArrowUpRight size={16} aria-hidden />
            </Link>
          ))}
        </nav>
      )}
    </div>
  )
}
