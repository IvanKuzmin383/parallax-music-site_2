"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, Heart, Shuffle, Undo2 } from "lucide-react"
import { generateNames, namingFormats, sourceError, type Options } from "@/lib/public-tools/naming-engine"
import { keepNamingChoice, validChoice, type NamingKind } from "@/lib/public-tools/naming-handoff"
import { styles as genres, themes } from "@/lib/public-tools/naming-words"
import { CopyButton } from "./controls"
import styles from "./naming-studio.module.css"

const examples = {
  artist: ["Мирра Март", "Клуб Юки", "Ромари", "Митя и трамваи", "Лея Лес", "Неосима"],
  song: ["Наше лето в старом кино", "Шёпот и свечи", "Пойдём пешком", "Письмо под дождём", "Искра и медленный танец", "Давай без слов"],
}

export function NamingStudio({ kind }: { kind: NamingKind }) {
  const router = useRouter()
  const artist = kind === "artist"
  const directions = artist ? genres : themes
  const storage = "parallax.tools.favorites." + kind
  const [options, setOptions] = useState<Options>({
    kind, source: "", language: "ru", direction: 0, format: 0,
  })
  const [casing, setCasing] = useState("auto")
  const [ideas, setIdeas] = useState(examples[kind])
  const [saved, setSaved] = useState<string[]>([])
  const [showSaved, setShowSaved] = useState(false)
  const [storageFailed, setStorageFailed] = useState(false)
  const [transferError, setTransferError] = useState("")
  const [previous, setPrevious] = useState<string[][]>([])
  const seen = useRef<string[]>(examples[kind])
  const collection = useRef<HTMLElement>(null)
  const invalid = sourceError(options)
  const rows = showSaved ? saved : ideas.map(value => casing === "upper" ? value.toUpperCase() :
    casing === "lower" ? value.toLowerCase() : value)

  useEffect(() => {
    try {
      const data: unknown = JSON.parse(localStorage.getItem(storage) ?? "[]")
      if (Array.isArray(data)) setSaved([...new Set(data.filter(value => validChoice(kind, value)))])
    } catch { setStorageFailed(true) }
  }, [storage, kind])

  function refresh(patch: Partial<Options> = {}) {
    const next = { ...options, ...patch }
    setOptions(next)
    setShowSaved(false)
    setTransferError("")
    const same = Object.keys(patch).length === 0
    setPrevious(same ? [...previous.slice(-9), ideas] : [])
    const variants = generateNames(next, same ? seen.current : [])
    seen.current = [...(same ? seen.current.slice(-120) : []), ...variants]
    setIdeas(variants)
  }

  function toggle(value: string) {
    const next = saved.includes(value) ? saved.filter(s => s !== value) : [value, ...saved]
    setSaved(next)
    try {
      localStorage.setItem(storage, JSON.stringify(next))
      setStorageFailed(false)
    } catch { setStorageFailed(true) }
  }

  function send(value: string) {
    if (!keepNamingChoice(kind, value)) {
      setTransferError("Перенос между страницами недоступен. Скопируйте вариант и вставьте вручную.")
      return
    }
    router.push(artist ? "/tools/artist-name-check#from-generator" : "/tools/release-check#metadata")
  }

  return <div className={styles.layout}>
    <form className="pm-stack pm-box" onSubmit={event => {
      event.preventDefault()
      if (invalid) return
      refresh()
      const results = collection.current
      if (results && results.getBoundingClientRect().top > window.innerHeight * .6) {
        results.scrollIntoView({ block: "start" })
      }
    }}>
      <h2>{artist ? "Звучание имени" : "Идея песни"}</h2>
      <label className="pm-field">{artist ? "Имя или часть слова" : "Ключевой образ или короткая фраза"}
        <input value={options.source} onChange={event => refresh({ source: event.target.value })}
          maxLength={artist ? 22 : 46} autoComplete="off" aria-invalid={Boolean(invalid)}
          placeholder={artist ? "Например, Лина" : "Например, последний поезд"} />
      </label>
      {invalid ? <p role="alert" className="pm-error">{invalid}</p> :
        <p className="pm-note">{artist ? "Одно слово без пробелов." : "Лучше всего подходит существительное в именительном падеже."} Можно оставить пустым.</p>}
      <div className={styles.fields}>
        <label className="pm-field">Язык
          <select value={options.language} onChange={e => refresh({ language: e.target.value as Options["language"] })}>
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className="pm-field">{artist ? "Стиль" : "Тема"}
          <select value={options.direction} onChange={e => refresh({ direction: Number(e.target.value) })}>
            {directions.map((label, index) => <option value={index} key={label}>{label}</option>)}
          </select>
        </label>
        <label className="pm-field">Формат
          <select value={options.format} onChange={e => refresh({ format: Number(e.target.value) })}>
            {namingFormats[kind].map((label, index) => <option value={index} key={label}>{label}</option>)}
          </select>
        </label>
        <label className="pm-field">Регистр
          <select value={casing} onChange={e => { setCasing(e.target.value); setShowSaved(false) }}>
            <option value="auto">Обычный</option>
            <option value="lower">строчные</option>
            <option value="upper">ПРОПИСНЫЕ</option>
          </select>
        </label>
      </div>
      {options.source && <p className="pm-note">Язык влияет на подсказки. Ваша основа остаётся без перевода.</p>}
      <div className="pm-actions">
        <button type="submit" className="pm-btn pm-primary" disabled={Boolean(invalid)}><Shuffle aria-hidden />Ещё варианты</button>
        {previous.length > 0 && !showSaved && <button className="pm-btn" type="button" onClick={() => {
          setIdeas(previous[previous.length - 1])
          setPrevious(previous.slice(0, -1))
        }}><Undo2 aria-hidden />Назад</button>}
      </div>
      <p className="pm-note">{artist
        ? "Проверьте понравившееся имя на музыкальных площадках. Поиск запустится после вашего подтверждения."
        : "Выберите «В релиз», чтобы перенести название в форму проверки трека и обложки."}</p>
    </form>

    <section ref={collection} className="pm-stack scroll-mt-24" aria-label="Подборка">
      <div className="pm-actions" role="group" aria-label="Показать">
        <button className="pm-btn" type="button" aria-pressed={!showSaved} onClick={() => setShowSaved(false)}>Варианты</button>
        <button className="pm-btn" type="button" aria-pressed={showSaved} onClick={() => setShowSaved(true)}>Избранное · {saved.length}</button>
      </div>
      {transferError && <p role="alert" className="pm-error">{transferError}</p>}
      {storageFailed && <p role="status" className="pm-error">Браузер ограничил хранение. Скопируйте избранное перед уходом.</p>}
      {showSaved && <p className="pm-note">{saved.length
        ? "Избранное хранится в этом браузере. Нажмите на сердце ещё раз, чтобы убрать вариант."
        : "Нажмите на сердце рядом с понравившимся вариантом, чтобы сохранить его в этом браузере."}</p>}
      <div aria-live="polite" className="sr-only">{!showSaved && rows.join(", ")}</div>
      {rows.length > 0 && <>
        <ul className={styles.list}>
          {rows.map(value => {
            const favorite = saved.includes(value)
            return <li key={value} className={styles.item}>
              <button type="button" className="pm-btn pm-icon" aria-pressed={favorite}
                aria-label={(favorite ? "Убрать из избранного " : "В избранное ") + value} onClick={() => toggle(value)}>
                <Heart aria-hidden fill={favorite ? "#ff6380" : "none"} />
              </button>
              <strong>{value}</strong>
              <div className={"pm-actions " + styles.actions}>
                <CopyButton value={value} label={"Скопировать " + value}>Копировать</CopyButton>
                <button className="pm-btn" type="button" onClick={() => send(value)}>
                  {artist ? "Проверить" : "В релиз"} <ArrowRight aria-hidden />
                </button>
              </div>
            </li>
          })}
        </ul>
        <div className="pm-actions">
          <CopyButton value={rows.join("\n")}>{showSaved ? "Скопировать избранное" : "Скопировать все"}</CopyButton>
        </div>
      </>}
    </section>
  </div>
}
