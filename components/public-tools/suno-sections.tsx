"use client"

import { useRef, useState } from "react"
import { ArrowDown, ArrowUp, CopyPlus, GripVertical, Minus, Plus, Trash2 } from "lucide-react"
import {
  applyPattern, duetParts, maxSections, moveSection, newSection, schedule, templates, type Section, type Song,
} from "@/lib/public-tools/prompt-arrangement"
import { deliveries, dynamics, events, parts, singers } from "@/lib/public-tools/prompt-palette"
import { Choice, type SongEditor } from "./suno-sound"
import styles from "./suno-prompts.module.css"

export function clockTime(seconds: number) {
  const full = Math.round(seconds)
  return Math.floor(full / 60) + ":" + String(full % 60).padStart(2, "0")
}

type SequenceProps = SongEditor & { selected: number; select: (id: number) => void }

export function Sequence({ song, update, selected, select }: SequenceProps) {
  const { sections } = song
  const { places, seconds, bars } = schedule(song)
  const active = sections.find(s => s.id === selected) ?? sections[0]
  const index = sections.indexOf(active)
  const [template, setTemplate] = useState(templates[0])
  const [insert, setInsert] = useState("Куплет")
  const [over, setOver] = useState<number>()
  const dragging = useRef<number | null>(null)
  const lane = useRef<HTMLDivElement>(null)
  const full = sections.length >= maxSections
  const hasVoice = song.voice !== "Без вокала"

  function replace(id: number, patch: Partial<Section>) {
    update({ sections: sections.map(s => s.id === id ? { ...s, ...patch } : s) })
  }
  function change(patch: Partial<Section>) {
    replace(active.id, patch)
  }
  function focusPart(id: number) {
    select(id)
    requestAnimationFrame(() => {
      const button = lane.current?.querySelector<HTMLButtonElement>('[data-part="' + id + '"]')
      button?.focus({ preventScroll: true })
      button?.scrollIntoView({ block: "nearest", inline: "nearest" })
    })
  }
  function add(clone: boolean) {
    if (full) return
    let id = 1
    while (sections.some(s => s.id === id)) id++
    const next = sections.slice()
    next.splice(index + 1, 0, clone ? { ...active, id } : newSection(id, insert))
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
    update({ sections: moveSection(sections, from, to) })
    focusPart(sections[from].id)
  }
  function length(s: Section, delta: number) {
    replace(s.id, { bars: Math.max(1, Math.min(64, s.bars + delta)) })
  }
  function loadPattern() {
    if (!window.confirm("Заменить текущую структуру вместе с текстами частей? Остальные настройки останутся.")) return
    update({ sections: applyPattern(template) })
    select(1)
  }

  return <div className="pm-stack">
    <div className={styles.row}>
      <Choice label="Схема песни" options={templates} value={template} set={setTemplate} />
      <button type="button" className="pm-btn" onClick={loadPattern}>Применить схему</button>
    </div>
    <div className={styles.barTitle}>
      <h3>Части трека</h3>
      <span className="pm-note">{bars} такт. · {seconds === null ? "Укажите темп" : "около " + clockTime(seconds)}</span>
    </div>
    <div className={styles.lane} ref={lane} aria-label="Последовательность частей">
      {sections.map((s, i) => <button key={s.id} type="button" data-part={s.id} className={styles.part}
        aria-pressed={s.id === active.id} aria-label={(i + 1) + ". " + s.kind + ", тактов " + s.bars}
        data-over={over === i} onClick={() => select(s.id)} draggable
        onDragStart={e => {
          dragging.current = i
          e.dataTransfer.effectAllowed = "move"
          e.dataTransfer.setData("text/plain", String(s.id))
        }}
        onDragOver={e => {
          if (dragging.current === null) return
          e.preventDefault()
          setOver(i)
          const parent = lane.current
          if (!parent) return
          const box = parent.getBoundingClientRect()
          if (e.clientY < box.top + 36) parent.scrollTop -= 18
          if (e.clientY > box.bottom - 36) parent.scrollTop += 18
        }}
        onDrop={e => {
          if (dragging.current === null) return
          e.preventDefault()
          move(dragging.current, i)
          dragging.current = null
          setOver(undefined)
        }}
        onDragEnd={() => { dragging.current = null; setOver(undefined) }}
        onKeyDown={e => {
          if (e.altKey || e.ctrlKey || e.metaKey || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return
          e.preventDefault()
          if (e.key === "ArrowUp" || e.key === "ArrowDown") move(i, i + (e.key === "ArrowUp" ? -1 : 1))
          else { length(s, e.key === "ArrowRight" ? 1 : -1); select(s.id) }
        }}>
        <GripVertical size={16} aria-hidden />
        <span className={styles.time}>{places[i] === null ? i + 1 : clockTime(places[i])}</span>
        <span className={styles.partName}>{s.kind}{s.words.trim() && <small>{s.words.trim()}</small>}</span>
        <span className={styles.mini} aria-hidden><span style={{ width: Math.min(100, 100 * s.bars / 32) + "%" }} /></span>
        <span>{s.bars} т.</span>
      </button>)}
    </div>
    <p className="pm-note">Перетащите часть или выберите её и используйте стрелки. Вверх и вниз меняют порядок, влево и вправо меняют длину. Время рассчитано по темпу и размеру.</p>
    <div className="pm-actions">
      <button className="pm-btn pm-icon" type="button" aria-label="Сдвинуть вверх" onClick={() => move(index, index - 1)} disabled={!index}><ArrowUp size={17} /></button>
      <button className="pm-btn pm-icon" type="button" aria-label="Сдвинуть вниз" onClick={() => move(index, index + 1)} disabled={index === sections.length - 1}><ArrowDown size={17} /></button>
      <button className="pm-btn" type="button" onClick={() => add(true)} disabled={full}><CopyPlus aria-hidden size={16} /> Дублировать</button>
      <button className="pm-btn pm-icon" type="button" aria-label="Удалить часть" onClick={remove} disabled={sections.length === 1}><Trash2 size={17} /></button>
    </div>
    <div className={styles.editPart}>
      <h3>{index + 1}. {active.kind}</h3>
      <div className={styles.pair}>
        <Choice label="Тип части" options={Object.keys(parts)} value={active.kind} set={kind => change({ kind })} />
        <Choice label="Динамика" options={Object.keys(dynamics)} empty="Не задавать" value={active.energy} set={energy => change({ energy })} />
      </div>
      <div>
        <label className="pm-field" htmlFor="suno-bars">Длина в тактах · {active.bars}</label>
        <div className={styles.duration}>
          <button type="button" className="pm-btn pm-icon" disabled={active.bars === 1} aria-label="Убрать такт" onClick={() => length(active, -1)}><Minus size={16} /></button>
          <input id="suno-bars" type="range" min={1} max={64} value={active.bars} onChange={e => change({ bars: Number(e.target.value) })} />
          <button type="button" className="pm-btn pm-icon" disabled={active.bars === 64} aria-label="Добавить такт" onClick={() => length(active, 1)}><Plus size={16} /></button>
        </div>
      </div>
      {hasVoice && <div className={styles.pair}>
        <Choice label="Кто поёт" options={Object.keys(singers)} value={active.singer} set={singer => change({ singer })} empty="Как во всём треке" />
        {active.singer !== "Без вокала" && <Choice label="Подача партии" options={Object.keys(deliveries)} value={active.delivery}
          set={delivery => change({ delivery })} empty="Как во всём треке" />}
      </div>}
      {hasVoice && active.singer !== "Без вокала" && <label className="pm-field">Ваш текст для этой части
        <textarea value={active.words} rows={4} maxLength={5000} onChange={e => change({ words: e.target.value })} placeholder="Каждая строчка с новой строки" />
      </label>}
      <label className="pm-field">Аранжировка этой части
        <input value={active.arrangement} maxLength={240} placeholder="Например, muted guitars, half-time drums" onChange={e => change({ arrangement: e.target.value })} />
      </label>
      <Choice label="Звуковой эффект" options={Object.keys(events)} value={active.event} set={event => change({ event })} empty="Без эффекта" />
    </div>
    <div className={styles.row}>
      <Choice label="После выбранной части" options={Object.keys(parts)} value={insert} set={setInsert} />
      <button className="pm-btn" disabled={full} type="button" onClick={() => add(false)}><Plus aria-hidden size={16} /> Добавить часть</button>
    </div>
    {full && <p className="pm-note">В треке до {maxSections} частей.</p>}
    {song.voice === "Дуэт" && <button className="pm-btn" type="button" onClick={() => {
      if (!sections.some(s => s.singer) || window.confirm("Перераспределить голоса в куплетах и припевах?")) {
        update({ sections: duetParts(sections) })
      }
    }}>Чередовать голоса и петь припевы вместе</button>}
    <label className="pm-field">Пожелания к структуре для студии Parallax
      <input maxLength={240} value={song.structure} onChange={e => update({ structure: e.target.value })} />
    </label>
    <p className="pm-note">Для Lyrics разбивайте длинные фразы на короткие строки. Чтобы сохранить слова припева, дублируйте часть целиком.</p>
  </div>
}
