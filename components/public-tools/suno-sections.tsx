"use client"

import { useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react"
import { ArrowLeft, ArrowRight, CopyPlus, GripVertical, Minus, Plus, Trash2 } from "lucide-react"
import {
  applyPattern, duetParts, maxSections, moveSection, newSection, schedule, templates, type Section, type Song,
} from "@/lib/public-tools/prompt-arrangement"
import { arrangementTags, backing, deliveries, dynamics, endings, events, instrumentNames, parts, phrase, singers } from "@/lib/public-tools/prompt-palette"
import { Choice, type SongEditor } from "./suno-sound"
import styles from "./suno-prompts.module.css"
import css from "./suno-timeline.module.css"

export function clockTime(seconds: number) {
  const full = Math.round(seconds)
  return Math.floor(full / 60) + ":" + String(full % 60).padStart(2, "0")
}

function label(sections: Section[], index: number, english = false) {
  const kind = sections[index].kind
  const matching = sections.filter(s => s.kind === kind)
  const suffix = matching.length > 1 ? " " + (matching.indexOf(sections[index]) + 1) : ""
  return (english ? phrase(parts, kind) : kind) + suffix
}

function tint(kind: string) {
  if (["Припев", "Финал", "Хук", "Дроп"].includes(kind)) return "#ff7089"
  if (["Куплет", "Речитатив", "Бит"].includes(kind)) return "#83baff"
  if (["Предприпев", "Постприпев", "Разгон", "Подводка"].includes(kind)) return "#ffc27d"
  if (["Соло", "Бридж", "Проигрыш", "Брейкдаун"].includes(kind)) return "#bf9aff"
  return "#6adbc3"
}

type SequenceProps = SongEditor & { selected: number; select: (id: number) => void }
type Gesture = {
  source: number; x: number; y: number; step: number; resize: boolean; pointer: number
}

const shortNames: Record<string, string> = {
  "Инструментальное вступление": "Интро", "Инструментальный финал": "Аутро", "Финальный аккорд": "Аккорд",
}

const quick = ["Куплет", "Предприпев", "Припев", "Бридж", "Соло", "Дроп"]

export function Sequence({ song, update, selected, select, children }: SequenceProps & { children: ReactNode }) {
  const { sections } = song
  const active = sections.find(s => s.id === selected) ?? sections[0]
  const index = sections.indexOf(active)
  const drag = useRef<Gesture | null>(null)
  const [over, setOver] = useState<number>()
  const [preview, setPreview] = useState<{ id: number; bars: number }>()
  const visible = preview ? sections.map(s => s.id === preview.id ? { ...s, bars: preview.bars } : s) : sections
  const { places, seconds, bars } = schedule({ ...song, sections: visible })
  const lane = useRef<HTMLDivElement>(null)
  const full = sections.length >= maxSections
  const [expanded, setExpanded] = useState(false)

  function focusPart(id: number) {
    select(id)
    requestAnimationFrame(() => {
      const button = lane.current?.querySelector<HTMLButtonElement>('[data-part="' + id + '"]')
      button?.focus({ preventScroll: true })
      const rect = button?.getBoundingClientRect()
      if (rect && (rect.top < 90 || rect.bottom > window.innerHeight)) button?.scrollIntoView({ block: "center" })
    })
  }
  function add(kind: string, clone = false) {
    if (full) return
    let id = 1
    while (sections.some(s => s.id === id)) id++
    const next = sections.slice()
    next.splice(index + 1, 0, clone ? { ...active, id } : newSection(id, kind, ["Вступление", "Предприпев", "Кода"].includes(kind) ? 4 : 8))
    update({ sections: next })
    focusPart(id)
  }
  function remove() {
    if (sections.length === 1 || (active.words.trim() && !window.confirm("Удалить часть вместе с её текстом?"))) return
    const next = sections.filter(s => s.id !== active.id)
    update({ sections: next })
    focusPart(next[Math.min(index, next.length - 1)].id)
  }
  function move(from: number, to: number) {
    const next = moveSection(sections, from, to)
    if (next !== sections) update({ sections: next })
    focusPart(sections[from].id)
  }
  function resize(s: Section, value: number) {
    const length = Math.max(1, Math.min(64, value))
    if (length !== s.bars) update({ sections: sections.map(item => item === s ? { ...s, bars: length } : item) })
    select(s.id)
  }
  function start(e: PointerEvent, source: number, resizing: boolean) {
    if (e.button !== 0 || !e.isPrimary || drag.current || !lane.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      source, resize: resizing, x: e.clientX, y: e.clientY, pointer: e.pointerId,
      step: Math.max(6, lane.current.clientWidth / bars),
    }
  }
  function target(e: PointerEvent) {
    const card = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-index]")
    return card && lane.current?.contains(card) ? Number(card.dataset.index) : undefined
  }
  function track(e: PointerEvent, end = false) {
    const g = drag.current
    if (!g || g.pointer !== e.pointerId) return
    const source = sections[g.source]
    if (!source) return cancel()
    if (g.resize) {
      const length = Math.min(64, Math.max(1, source.bars + Math.round((e.clientX - g.x) / g.step)))
      if (end) resize(source, length)
      else setPreview({ id: source.id, bars: length })
    } else if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 5) {
      const position = target(e)
      if (end && position !== undefined) move(g.source, position)
      else setOver(position)
    }
    if (end) cancel()
  }
  function cancel() {
    drag.current = null
    setOver(undefined)
    setPreview(undefined)
  }

  return <section className={css.composer} aria-label="Визуальный редактор песни">
    <div className={styles.barTitle}>
      <div className={styles.chips}>
        <h2>Структура песни</h2>
        <span className="pm-note">{bars} такт. · {seconds === null ? "Укажите темп" : "≈ " + clockTime(seconds)}</span>
      </div>
      <div className={styles.chips}>
        <select className={css.scheme} aria-label="Схема песни" value="" onChange={e => {
          const name = e.target.value
          if (!name || !window.confirm("Заменить секции и их тексты схемой «" + name + "»? Настройки звучания сохранятся.")) return
          update({ sections: applyPattern(name) })
          select(1)
        }}>
          <option value="" disabled>Схемы</option>
          {templates.map(name => <option key={name}>{name}</option>)}
        </select>
        {children}
      </div>
    </div>
    <div className={css.ruler} aria-label="Длительность секций в масштабе">
      {visible.map((s, i) => <button key={s.id} type="button" style={{ backgroundColor: tint(s.kind), flex: s.bars }}
        tabIndex={-1} aria-label={"Перейти к секции " + label(visible, i)} title={label(visible, i) + " · " + s.bars + " такт."}
        aria-pressed={s.id === active.id} onClick={() => focusPart(s.id)} />)}
    </div>
    <div className={css.lane} ref={lane} onPointerMove={e => track(e)} onPointerUp={e => track(e, true)}
      onPointerCancel={cancel} onLostPointerCapture={cancel} aria-label="Последовательность частей">
      {visible.map((s, i) => {
        const name = label(visible, i)
        const lead = song.voice === "Без вокала" ? song.voice : s.singer || song.voice
        const title = name + " · " + label(visible, i, true) + " · " + s.bars + " такт. · " + lead
        return <div key={s.id} className={css.block} data-index={i} data-selected={s.id === active.id} data-over={over === i}
          style={{ "--tint": tint(s.kind), flexGrow: s.bars } as CSSProperties}>
          <button type="button" className={css.card} data-part={s.id} title={title} aria-label={title} aria-pressed={s.id === active.id}
            onClick={() => select(s.id)}
            onPointerDown={e => start(e, i, false)}
            onKeyDown={e => {
              if (e.altKey || e.ctrlKey || e.metaKey || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return
              e.preventDefault()
              if (e.key === "ArrowUp" || e.key === "ArrowDown") move(i, i + (e.key === "ArrowUp" ? -1 : 1))
              else resize(sections[i], s.bars + (e.key === "ArrowRight" ? 1 : -1))
            }}>
            <span className={css.timing}>{places[i] === null ? "#" + (i + 1) : clockTime(places[i])}<span>{s.bars} т.</span></span>
            <strong>{shortNames[s.kind] ? name.replace(s.kind, shortNames[s.kind]) : name}</strong>
            <span className={css.caption} translate="no">{song.voice === "Дуэт" || s.singer ? lead : label(visible, i, true)}{s.words.trim() && " •"}</span>
          </button>
          <span className={css.handle} onPointerDown={e => start(e, i, true)}
            title="Потяните, чтобы изменить число тактов" aria-hidden><GripVertical size={14} /></span>
        </div>
      })}
    </div>
    <div className={styles.barTitle}>
      <div className={styles.chips}>
        {Object.keys(parts).filter(k => expanded || quick.includes(k)).map(kind =>
          <button key={kind} className={styles.chip} type="button" disabled={full} aria-label={"Добавить " + kind}
            onClick={() => add(kind)}><Plus size={14} color={tint(kind)} aria-hidden />{kind}</button>)}
        <button type="button" className={styles.chip} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Свернуть" : "Ещё"}
        </button>
      </div>
      <div className="pm-actions" role="group" aria-label="Действия с выбранной секцией">
        <button className="pm-btn pm-icon" type="button" title="Сдвинуть влево" aria-label="Сдвинуть влево" onClick={() => move(index, index - 1)} disabled={!index}><ArrowLeft size={16} /></button>
        <button className="pm-btn pm-icon" type="button" title="Сдвинуть вправо" aria-label="Сдвинуть вправо" onClick={() => move(index, index + 1)} disabled={index === sections.length - 1}><ArrowRight size={16} /></button>
        <button className="pm-btn" type="button" onClick={() => add(active.kind, true)} disabled={full}><CopyPlus aria-hidden size={16} /> Дублировать</button>
        <button className="pm-btn pm-icon" type="button" title="Удалить часть" aria-label="Удалить часть" onClick={remove} disabled={sections.length === 1}><Trash2 size={16} /></button>
      </div>
    </div>
    {full ? <p className="pm-note">В треке до {maxSections} частей.</p> :
      <p className="pm-note">Перетащите блок для перестановки, потяните за правый край для изменения длины. Новая секция появится после выбранной.</p>}
  </section>
}

export function SectionEditor({ song, update, selected, select }: SequenceProps) {
  const { sections } = song
  const active = sections.find(s => s.id === selected) ?? sections[0]
  const index = sections.indexOf(active)
  const [allWords, setAllWords] = useState(false)
  const hasVoice = song.voice !== "Без вокала"
  const timing = schedule(song)
  const duration = timing.seconds === null ? null : timing.seconds * active.bars / timing.bars
  const sings = hasVoice && active.singer !== "Без вокала"
  const tags = active.arrangementTags ?? []
  function change(patch: Partial<Section>, id = active.id) {
    update({ sections: sections.map(s => s.id === id ? { ...s, ...patch } : s) })
  }
  const targets = sections.filter(s => s.kind === active.kind && s !== active && s.singer !== "Без вокала")
  return <div className="pm-stack">
    <div className={styles.barTitle}>
      <h3 style={{color: tint(active.kind)}}>{label(sections, index)} · {label(sections, index, true)}</h3>
      {hasVoice && <button className={styles.chip} type="button" aria-pressed={allWords}
        onClick={() => setAllWords(!allWords)}>{allWords ? "Одна секция" : "Все тексты"}</button>}
    </div>
    {allWords && hasVoice ? <>
      {sections.map((s,i) => <label key={s.id} className="pm-field">{label(sections, i)} · {label(sections, i, true)}
        <textarea rows={3} value={s.words} maxLength={5000} onFocus={() => select(s.id)}
          onChange={e => change({words: e.target.value},s.id)} />
        {s.singer === "Без вокала" && <span className="pm-note">В этой секции выключен вокал. Слова не попадут в Lyrics.</span>}
      </label>)}
      <button type="button" className={styles.chip} onClick={() => setAllWords(false)}>К настройкам секции</button>
    </> : <>
      {sings && <label className="pm-field">Слова секции
        <textarea value={active.words} rows={3} maxLength={5000} onChange={e => change({ words: e.target.value })}
          placeholder="Вставьте строки песни на языке исполнения" />
      </label>}
      {sings && active.words.trim() && !!targets.length && <button type="button" className={styles.chip} onClick={() => {
        if (targets.some(t => t.words.trim() && t.words !== active.words) && !window.confirm("Заменить текст в остальных секциях этого типа?")) return
        update({ sections: sections.map(s => targets.includes(s) ? { ...s, words: active.words } : s) })
      }}>Повторить текст в остальных секциях «{active.kind}»</button>}
      <div className={styles.pair}>
        <Choice label="Тип секции" options={Object.keys(parts)} value={active.kind} set={kind => change({ kind })} />
        <Choice label="Динамика" options={Object.keys(dynamics)} empty="Не задавать" value={active.energy} set={energy => change({ energy })} />
      </div>
      <div>
        <div className={styles.barTitle}>
          <label className="pm-field" htmlFor="suno-bars">Длина · {active.bars} такт.{duration !== null && " · " + clockTime(duration)}</label>
          <div className={styles.chips}>{[4,8,12,16,32].map(bars => <button className={styles.chip} key={bars} type="button"
            aria-label={bars + " такт."} aria-pressed={active.bars === bars} onClick={() => change({bars})}>{bars}</button>)}</div>
        </div>
        <div className={styles.duration}>
          <button type="button" className="pm-btn pm-icon" disabled={active.bars === 1} aria-label="Убрать такт" onClick={() => change({ bars: active.bars - 1 })}><Minus size={16} /></button>
          <input id="suno-bars" type="range" min={1} max={64} value={active.bars} onChange={e => change({ bars: Number(e.target.value) })} />
          <button type="button" className="pm-btn pm-icon" disabled={active.bars === 64} aria-label="Добавить такт" onClick={() => change({ bars: active.bars + 1 })}><Plus size={16} /></button>
        </div>
      </div>
      <details className={styles.details}>
        <summary>Вокал, эффекты и аранжировка</summary>
        <div className="pm-stack mt-3">
          {hasVoice && <div className={styles.pair}>
            <Choice label="Кто поёт" options={Object.keys(singers)} value={active.singer} set={singer => change({ singer })} empty="Как во всём треке" />
            {sings && <Choice label="Подача партии" options={Object.keys(deliveries)} value={active.delivery}
              set={delivery => change({ delivery })} empty="Как во всём треке" />}
          </div>}
          <div className={styles.pair}>
            {sings && <Choice label="Бэк-вокал" options={Object.keys(backing)} value={active.backing ?? ""} set={value => change({ backing: value })} empty="Не задавать" />}
            <Choice label="Звуковой эффект" options={Object.keys(events)} value={active.event} set={event => change({ event })} empty="Без эффекта" />
          </div>
          {active.kind === "Соло" && <Choice label="Солирующий инструмент" value={active.solo ?? ""} empty="Не задавать"
            set={solo => change({solo})} options={Object.keys(instrumentNames)} />}
          {["Финал", "Кода", "Финальный аккорд", "Инструментальный финал", "Затухание"].includes(active.kind) &&
            <Choice label="Как закончить" value={active.ending ?? ""} empty="Не задавать"
              set={ending => change({ending})} options={Object.keys(endings)} />}
          <h3>Аранжировка секции</h3>
          <div className={styles.chips}>
            {Object.entries(arrangementTags).map(([name, en]) => <button type="button" key={name} title={en} className={styles.chip}
              aria-pressed={tags.includes(name)} onClick={() => change({ arrangementTags: tags.includes(name) ? tags.filter(t => t !== name) : [...tags, name] })}>{name}</button>)}
          </div>
          <label className="pm-field">Свои указания для секции
            <input value={active.arrangement} maxLength={240} placeholder="muted guitars, half-time drums" onChange={e => change({ arrangement: e.target.value })} />
          </label>
          {song.voice === "Дуэт" && <button className="pm-btn" type="button" onClick={() => {
            if (!sections.some(s => s.singer) || window.confirm("Перераспределить голоса в куплетах и припевах?")) update({ sections: duetParts(sections) })
          }}>Чередовать голоса и петь припевы вместе</button>}
          <label className="pm-field">Пожелания к структуре для студии Parallax
            <input maxLength={240} value={song.structure} placeholder="Start with the chorus" onChange={e => update({ structure: e.target.value })} />
          </label>
        </div>
      </details>
    </>}
  </div>
}
