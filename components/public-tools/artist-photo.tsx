"use client"

import { useEffect, useRef, useState, type PointerEvent } from "react"
import { Aperture, ArrowDownToLine, Check, FileArchive, ImagePlus, RotateCcw, Upload } from "lucide-react"
import { clamp, encodePhoto, formats, frame, initialCrop, paint, type Crop, type PhotoFormat, type Point, type Promo } from "@/lib/public-tools/artist-photo"
import { photoZip } from "@/lib/public-tools/photo-zip"
import { trackGoal } from "@/lib/analytics"
import s from "./artist-photo.module.css"

const demo = "/pop-artist-performing-colorful-stage-lights.jpg"
const accept = "image/jpeg,image/png,image/webp"
const emptyPromo: Promo = { artist: "", title: "", date: "", light: false }
const sample = { ...emptyPromo, artist: "NOVA", title: "Спектр" }

async function decode(file?: File) {
  if (file && (!accept.split(",").includes(file.type) || file.size > 25 * 1024 ** 2))
    throw new Error("Выберите JPG, PNG или WebP до 25 МБ.")
  const img = new Image()
  img.src = file ? URL.createObjectURL(file) : demo
  try {
    await img.decode()
    if (!img.naturalWidth || img.naturalWidth * img.naturalHeight > 50_000_000) throw new Error()
    return img
  } catch {
    throw new Error("Не удалось открыть фото. Проверьте файл и разрешение до 50 Мп.")
  } finally { if (file) URL.revokeObjectURL(img.src) }
}

function Canvas({ img, f, crop, promo, max = 340 }: {
  img: HTMLImageElement; f: PhotoFormat; crop: Crop; promo: Promo; max?: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const id = requestAnimationFrame(() => { if (ref.current) paint(ref.current, img, f, crop, promo, max) })
    return () => cancelAnimationFrame(id)
  }, [crop, img, f, promo, max])
  return <canvas ref={ref} aria-label={f.site + " · " + f.label} style={{ aspectRatio: f.width / f.height }} />
}

function position(e: PointerEvent<HTMLElement>) {
  const box = e.currentTarget.getBoundingClientRect()
  return { x: clamp((e.clientX - box.left) / box.width), y: clamp((e.clientY - box.top) / box.height) }
}

export default function ArtistPhoto() {
  const [img, setImg] = useState<HTMLImageElement>()
  const [editing, setEditing] = useState(false)
  const [focus, setFocus] = useState<Point>({ x: .43, y: .25 })
  const [current, select] = useState(formats[0])
  const [edits, setEdits] = useState<Record<string, Crop>>({})
  const [promo, setPromo] = useState<Promo>(emptyPromo)
  const [skip, setSkip] = useState<string[]>([])
  const [guides, setGuides] = useState(true)
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [hover, setHover] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const source = useRef<HTMLCanvasElement>(null)
  const sequence = useRef(0)
  const drag = useRef<{ pos: Point; crop: Crop } | undefined>(undefined)
  const cropFor = (f: PhotoFormat) => edits[f.id] ?? initialCrop(f, focus)
  const crop = cropFor(current)
  const layout = (f: PhotoFormat) => frame(f, img!.naturalWidth, img!.naturalHeight, cropFor(f))
  const selected = img ? formats.filter(f => !skip.includes(f.id) && !layout(f).blocked) : []
  const active = img && layout(current)

  async function load(file?: File, cover = false) {
    const id = ++sequence.current
    setError("")
    if (file) setBusy("Открываем фото…")
    try {
      const photo = await decode(file)
      if (sequence.current !== id) return
      if (cover) { setPromo(p => ({ ...p, cover: photo })); return }
      setImg(photo)
      setEditing(!!file)
      setFocus(file ? { x: .5, y: .4 } : { x: .43, y: .25 })
      setEdits({})
      select(formats[0])
      setSkip([])
      setPromo(emptyPromo)
    } catch (e) {
      if (id === sequence.current && file) setError((e as Error).message)
    } finally { if (id === sequence.current) setBusy("") }
  }

  useEffect(() => {
    let active = true
    const initialRequest = sequence.current
    void decode().then(photo => {
      if (active && sequence.current === initialRequest) setImg(photo)
    }).catch(() => {
      // Пример необязателен. Пользователь по-прежнему может выбрать своё фото.
    })
    return () => { active = false }
  }, [])
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const file = e.clipboardData?.files[0]
      if (!busy && file && !(e.target instanceof HTMLInputElement)) void load(file)
    }
    window.addEventListener("paste", paste)
    return () => window.removeEventListener("paste", paste)
  }, [busy])
  useEffect(() => {
    const canvas = source.current
    if (!canvas || !img) return
    const scale = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight))
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height)
  }, [img, editing])

  function adjust(change: Partial<Crop>) {
    setEdits(prev => ({ ...prev, [current.id]: { ...crop, ...change } }))
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start || !active || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const pos = position(e)
    adjust({
      x: clamp(start.crop.x - (pos.x - start.pos.x) * current.width / active.dx),
      y: clamp(start.crop.y - (pos.y - start.pos.y) * current.height / active.dy),
    })
  }
  async function save(zip: boolean) {
    if (!img || busy) return
    setError("")
    try {
      const items = zip ? selected : [current]
      const files = []
      for (const [i, f] of items.entries()) {
        setBusy("Подготовка " + (i + 1) + " из " + items.length)
        files.push(await encodePhoto(img, f, cropFor(f), promo))
      }
      const link = document.createElement("a")
      link.href = URL.createObjectURL(zip ? await photoZip(files) : files[0].blob)
      link.download = zip ? "Parallax-artist.zip" : files[0].name
      link.click()
      if (img.src.startsWith("blob:")) trackGoal("tool_free_used", { tool: "artist-photo", variant: zip ? "zip" : current.id })
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    } catch (e) { setError((e as Error).message) } finally { setBusy("") }
  }

  const upload = <button className={"pm-btn " + (editing ? "" : "pm-primary")} disabled={!!busy} onClick={() => input.current?.click()}>
    <Upload />{editing ? "Заменить фото" : "Загрузить фото"}
  </button>

  return <div className={"pm-stack " + (hover ? s.over : "")} onDragOver={e => { e.preventDefault(); setHover(true) }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(false) }}
    onDrop={e => { e.preventDefault(); setHover(false); const file = e.dataTransfer.files[0]; if (!busy && file) void load(file) }}>
    <input hidden ref={input} type="file" accept={accept} aria-label="Фото артиста" onChange={e => {
      const file = e.target.files?.[0]; if (file) void load(file); e.target.value = ""
    }} />
    {error && <p role="alert" className="pm-error">{error}</p>}
    {!editing && <div className={s.intro}>
      <div className="pm-stack">
        <Aperture size={32} color="#ff617e" />
        <h2>Один портрет, {formats.length} форматов</h2>
        <p className="pm-note">Перетащите фото сюда или вставьте из буфера. Отметьте лицо один раз, чтобы сразу настроить все кадры.</p>
        <div className="pm-actions">{upload}
          <button className="pm-btn" disabled={!img || !!busy} onClick={() => setEditing(true)}>Попробовать на примере</button>
        </div>
        <p className="pm-note">JPG, PNG, WebP до 25 МБ. Фото остаётся на устройстве.</p>
      </div>
      <div className={s.mosaic}>
        {img && formats.slice(0, 4).map(f => <button key={f.id} onClick={() => { setEditing(true); select(f) }}>
          <Canvas img={img} f={f} crop={{ ...cropFor(f), zoom: f.id === "spotify" ? 1.8 : 1 }} promo={sample} max={700} />
          <span>{f.site}</span>
        </button>)}
      </div>
    </div>}
    {editing && img && active && <>
      <div className={s.head}>
        <div className="pm-actions">{upload}<span className="pm-note">{img.naturalWidth} × {img.naturalHeight} px</span></div>
        <div className="pm-actions">
          <button className="pm-btn" onClick={() => void load()} disabled={!!busy}>Начать заново</button>
          <button className="pm-btn pm-primary" disabled={!!busy || !selected.length} onClick={() => void save(true)}><FileArchive />Скачать ZIP · {selected.length}</button>
        </div>
      </div>
      <div className={s.editor}>
        <section className="pm-stack">
          <h3>Фокус для всех кадров</h3>
          <div className={s.stage}>
            <div className={s.surface} onPointerDown={e => { setFocus(position(e)); setEdits({}) }}>
              <canvas ref={source} aria-label="Укажите центр лица" />
              <span className={s.marker} style={{ left: focus.x * 100 + "%", top: focus.y * 100 + "%" }} />
            </div>
          </div>
          <p className="pm-note">Нажмите на лицо. Новый фокус заменит ручную настройку кадров.</p>
        </section>
        <section className="pm-stack">
          <div className={s.head}><h3>{current.site} · {current.label}</h3>
            <span className="pm-note">{active.width} × {active.height}</span></div>
          <div className={s.stage}>
            <div className={s.surface + " " + s.drag} onPointerDown={e => {
              e.currentTarget.setPointerCapture(e.pointerId); drag.current = { pos: position(e), crop }
            }} onPointerMove={move} onLostPointerCapture={() => { drag.current = undefined }}>
              <Canvas img={img} f={current} crop={crop} promo={promo} max={1080} />
              {guides && current.guide && current.guide !== "promo" && <span className={s[current.guide]} />}
            </div>
          </div>
          <div className={s.head}>
            <span className="pm-note">Перетащите кадр для точной настройки</span>
            {(current.guide === "circle" || current.guide === "tv") && <label className="pm-actions">
              <input type="checkbox" checked={guides} onChange={e => setGuides(e.target.checked)} />
              {current.guide === "tv" ? "Зона для текста" : "Граница аватара"}
            </label>}
          </div>
        </section>
        <div className="pm-stack">
          <label className="pm-field">Кадрирование
            <select value={crop.mode} onChange={e => adjust({ mode: e.target.value as Crop["mode"], zoom: 1 })}>
              <option value="fill">Заполнить кадр</option><option value="blur">Вписать с размытием</option><option value="black">Вписать на тёмный фон</option>
            </select>
          </label>
          {(["zoom", "x", "y"] as const).map(key => <label key={key} className="pm-field">
            <span className={s.head}>{({ zoom: "Масштаб", x: "По горизонтали", y: "По вертикали" })[key]}<span>{Math.round(crop[key]*100)}%</span></span>
            <input type="range" min={key === "zoom" ? 100 : 0} max={key === "zoom" ? 350 : 100} value={Math.round(crop[key]*100)}
              disabled={(key === "x" && active.dx <= current.width) || (key === "y" && active.dy <= current.height)}
              onChange={e => adjust({ [key]: Number(e.target.value) / 100 })} />
          </label>)}
          <div className="pm-actions">
            <button className="pm-btn pm-icon" title="Сбросить кадр" aria-label="Сбросить кадр" onClick={() => adjust(initialCrop(current, focus))}><RotateCcw /></button>
            <button className="pm-btn" disabled={!!busy || active.blocked} onClick={() => void save(false)}><ArrowDownToLine />Скачать JPG</button>
          </div>
          {active.scale > 1 && <p className="pm-note">{current.id === "apple" ? "Для Apple сохраняем исходное разрешение без увеличения." : "Кадр увеличен. Для лучшей резкости возьмите более крупный снимок."}</p>}
        </div>
      </div>
      {current.guide === "promo" && <div className="pm-box pm-actions">
        <label className="pm-field">Артист<input maxLength={32} value={promo.artist} onChange={e => setPromo({ ...promo, artist: e.target.value })} /></label>
        <label className="pm-field">Название релиза<input maxLength={42} value={promo.title} onChange={e => setPromo({ ...promo, title: e.target.value })} /></label>
        <label className="pm-field">Дата выхода<input type="date" value={promo.date} onChange={e => setPromo({ ...promo, date: e.target.value })} /></label>
        <label className="pm-btn"><ImagePlus />Обложка<input className="sr-only" type="file" accept={accept} disabled={!!busy}
          onChange={e => { const file = e.target.files?.[0]; if (file) void load(file, true); e.target.value = "" }} /></label>
        {promo.cover && <button className="pm-btn" onClick={() => setPromo({ ...promo, cover: undefined })}>Убрать обложку</button>}
        <label className="pm-actions"><input type="checkbox" checked={promo.light} onChange={e => setPromo({ ...promo, light: e.target.checked })} />Светлый фон</label>
      </div>}
      <div className={s.head}><h3>Форматы для скачивания</h3>
        <button className="pm-btn" onClick={() => setSkip(skip.length ? [] : formats.map(f => f.id))}>{skip.length ? "Выбрать все" : "Снять выбор"}</button>
      </div>
      {layout(formats.find(f => f.id === "apple")!).blocked && <p className="pm-error">Apple Music исключён из ZIP. Уменьшите масштаб или выберите снимок с кадром от 800 × 800 пикселей.</p>}
      <div className={s.list}>
        {formats.map(f => {
          const r = layout(f)
          return <div key={f.id} className={s.tile} data-active={current === f}>
            <button aria-pressed={current === f} onClick={() => {
              select(f)
              if (window.matchMedia("(max-width: 62rem)").matches) document.querySelector("." + s.drag)?.scrollIntoView({ block: "center" })
            }}>
              <span className={s.thumb}><Canvas img={img} f={f} crop={cropFor(f)} promo={promo} /></span>
              <strong>{f.site}</strong>{f.label}<small>{r.width} × {r.height}</small>
            </button>
            <label><input aria-label={"В ZIP · " + f.site + " " + f.label} type="checkbox" checked={!r.blocked && !skip.includes(f.id)} disabled={r.blocked}
              onChange={e => setSkip(e.target.checked ? skip.filter(id => id !== f.id) : [...skip, f.id])} />
              {current === f && <Check size={16} aria-hidden />}</label>
          </div>
        })}
      </div>
    </>}
    {busy && <p role="status">{busy}</p>}
  </div>
}
