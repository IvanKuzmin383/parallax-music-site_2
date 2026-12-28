"use client"

import { useEffect, useRef, useState } from "react"
import { Eye, EyeOff, RotateCcw } from "lucide-react"
import {
  colors,
  fonts,
  roles,
  weights,
  type Captions,
  type LabelBoxes,
  type LabelStyle,
  type Point,
  type Role,
} from "@/lib/public-tools/studio/types"
import styles from "./music-visualizer.module.css"

const names = { title: "Трек", artist: "Исполнитель" }
type Controls = { role: Role; select: (role: Role) => void; move: (field: Role, pos?: Point) => void }
type Overlay = Controls & { boxes: LabelBoxes; width: number; height: number }

export function LabelOverlay({ boxes, width, height, select, move }: Overlay) {
  const drag = useRef<{ id: number; x: number; y: number; rect: DOMRect } | null>(null)
  const [guides, setGuides] = useState({ x: false, y: false })
  return (
    <>
      {guides.x && <i className={styles.guideX} />}
      {guides.y && <i className={styles.guideY} />}
      {roles.map((field) => {
        const box = boxes[field]
        if (!box) return null
        function clamp(x: number, y: number) {
          const keep = (v: number, span: number) => Math.max(span / 2, Math.min(1 - span / 2, v))
          move(field, { x: keep(x, box!.width), y: keep(y, box!.height) })
        }
        return (
          <button
            type="button"
            className={styles.hit}
            key={field}
            aria-label={"Переместить надпись «" + names[field] + "»"}
            style={{
              left: box.x * 100 + "%",
              top: box.y * 100 + "%",
              width: box.width * 100 + "%",
              height: box.height * 100 + "%",
            }}
            onClick={() => select(field)}
            onFocus={() => select(field)}
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0) return
              const rect = e.currentTarget.parentElement!.getBoundingClientRect()
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = {
                id: e.pointerId,
                rect,
                x: e.clientX - rect.width * box.x,
                y: e.clientY - rect.height * box.y,
              }
              select(field)
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d || d.id !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId)) return
              const { width: w, height: h } = d.rect
              const x = (e.clientX - d.x) / w,
                y = (e.clientY - d.y) / h
              const guide = { x: Math.abs(x - 0.5) * w < 5, y: Math.abs(y - 0.5) * h < 5 }
              setGuides(guide)
              clamp(guide.x ? 0.5 : x, guide.y ? 0.5 : y)
            }}
            onLostPointerCapture={() => {
              drag.current = null
              setGuides({ x: false, y: false })
            }}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 10 : 1
              if (e.key === "Home") move(field)
              else if (e.key === "ArrowLeft") clamp(box.x - step / width, box.y)
              else if (e.key === "ArrowRight") clamp(box.x + step / width, box.y)
              else if (e.key === "ArrowUp") clamp(box.x, box.y - step / height)
              else if (e.key === "ArrowDown") clamp(box.x, box.y + step / height)
              else return
              e.preventDefault()
            }}
          />
        )
      })}
    </>
  )
}

function Hex({ value, update }: { value: string; update: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <input
      value={text}
      placeholder="Авто"
      aria-label="Цвет надписи HEX"
      maxLength={7}
      onBlur={() => setText(value)}
      onChange={(e) => {
        const v = e.target.value.trim()
        setText(v)
        if (!v) update("")
        if (/^#?[a-f\d]{6}$/i.test(v)) update("#" + v.replace("#", "").toLowerCase())
      }}
    />
  )
}

export function LabelsPanel({
  role,
  select,
  move,
  captions,
  change,
  toggle,
  reset,
}: Controls & {
  captions: Captions
  change: (style: Partial<LabelStyle>) => void
  toggle: (shown: boolean) => void
  reset: () => void
}) {
  const label = captions[role],
    any = roles.some((key) => captions[key].visible)
  return (
    <section className={"pm-stack " + styles.section}>
      <div className={styles.row}>
        <h3>Надписи</h3>
        <button type="button" className={styles.auto} onClick={() => toggle(!any)}>
          {any ? "Скрыть обе" : "Показать обе"}
        </button>
      </div>
      <div className={styles.tabs}>
        {roles.map((key) => (
          <button key={key} type="button" className="pm-btn" aria-pressed={key === role} onClick={() => select(key)}>
            {names[key]}
          </button>
        ))}
        <button
          type="button"
          className="pm-btn pm-icon"
          aria-label={(label.visible ? "Скрыть" : "Показать") + " надпись «" + names[role] + "»"}
          aria-pressed={label.visible}
          onClick={() => change({ visible: !label.visible })}
        >
          {label.visible ? <Eye /> : <EyeOff />}
        </button>
      </div>
      <p className="pm-note">
        Двигайте текст на видео или стрелками. Shift увеличивает шаг, Home возвращает надпись на место.
      </p>
      <div className={styles.pair}>
        <label className="pm-field">
          Шрифт
          <select value={label.font} onChange={(e) => change({ font: e.target.value as LabelStyle["font"] })}>
            {Object.entries(fonts).map(([v, name]) => (
              <option key={v} value={v}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="pm-field">
          Начертание
          <select value={label.style} onChange={(e) => change({ style: e.target.value as LabelStyle["style"] })}>
            {Object.entries(weights).map(([v, name]) => (
              <option key={v} value={v}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={styles.gain}>
        Размер
        <input
          type="range"
          min="50"
          max="160"
          step="5"
          value={Math.round(label.scale * 100)}
          aria-label="Размер надписи"
          onChange={(e) => change({ scale: Number(e.target.value) / 100 })}
        />
        <span>{Math.round(label.scale * 100)}%</span>
      </label>
      <div className={styles.row}>
        <Hex key={role} value={label.color} update={(color) => change({ color })} />
        <button type="button" className={styles.auto} aria-pressed={!label.color} onClick={() => change({ color: "" })}>
          Цвет по шаблону
        </button>
      </div>
      <div className={styles.swatches} role="group" aria-label="Цвет надписи">
        {colors.map((color) => (
          <button
            type="button"
            key={color}
            style={{ backgroundColor: color }}
            aria-pressed={label.color === color}
            aria-label={"Надпись " + color}
            onClick={() => change({ color })}
          />
        ))}
        <input
          type="color"
          aria-label="Свой цвет надписи"
          value={label.color || "#ffffff"}
          onChange={(e) => change({ color: e.target.value })}
        />
      </div>
      <div className={styles.row}>
        <button type="button" className={styles.auto} onClick={() => move(role)}>
          Сбросить положение
        </button>
        <button type="button" className={styles.auto} aria-label="Сбросить все надписи" onClick={reset}>
          <RotateCcw size={13} />
          Сбросить всё
        </button>
      </div>
    </section>
  )
}
