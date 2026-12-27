"use client"

import { useMemo, useRef, useState } from "react"
import { Download, Redo2, Undo2, WandSparkles } from "lucide-react"
import {
  acute, analyze, applyStress, formatText, getStressDictionary, isVowel, marked, splitText,
  type StressDictionary, type Style,
} from "@/lib/public-tools/word-stress"
import { CopyButton } from "./controls"
import s from "./word-stress.module.css"

const example = "[Verse]\nНа горе старинный замок.\nНа двери висит замок.\n\n[Chorus]\nЯ плачу от счастья,\nЯ плачу за билет."
const limit = 20000
const modes = [["accent", "Молоко́"], ["capital", "МолокО"], ["plain", "Без знаков"]] as const

type Props = { initialText?: string; onApply?: (text: string) => void }
export default function WordStress({ initialText = "", onApply }: Props) {
  const [text, setText] = useState(initialText)
  const [dict, setDict] = useState<StressDictionary>()
  const [mode, setMode] = useState<Style>("accent")
  const [error, setError] = useState(false)
  const [pending, setPending] = useState(false)
  const [selected, select] = useState(-1)
  const [undo, setUndo] = useState<string[]>([])
  const [redo, setRedo] = useState<string[]>([])
  const [reviewed, review] = useState<Set<number>>(new Set())
  const panel = useRef<HTMLDivElement>(null)
  const revision = useRef(0)
  const tooLong = text.length > 2 * limit || text.replaceAll(acute, "").length > limit
  const parts = useMemo(() => tooLong ? [] : splitText(text), [text, tooLong])
  const suggestions = useMemo(() => analyze(parts, dict), [parts, dict])
  const current = parts[selected]
  const output = formatText(parts, mode)
  const count = parts.filter(p => p.mark >= 0).length
  const hasWords = parts.some(p => p.word)
  const checks = suggestions.flatMap(({ uncertain, position }, i) => {
    const p = parts[i]
    return dict && !reviewed.has(i) && (uncertain || (p.vowels.length > 1 && p.mark < 0 && position < 0)) ? [i] : []
  })
  const checkSet = new Set(checks)

  function update(value: string, manualIndex?: number) {
    if (text !== value) {
      setUndo(prev => [...prev.slice(-29), text])
      setRedo([])
      setText(value)
    }
    revision.current++
    if (manualIndex == null) {
      review(new Set())
      select(-1)
    } else {
      review(prev => new Set(prev).add(manualIndex))
      select(manualIndex)
    }
  }

  function travel(forward: boolean) {
    const stack = forward ? redo : undo
    const next = stack.at(-1)
    if (next == null) return
    revision.current++
    setUndo(forward ? [...undo, text] : undo.slice(0, -1))
    setRedo(forward ? redo.slice(0, -1) : [...redo, text])
    setText(next)
    select(-1)
    review(new Set())
  }

  async function automatic() {
    const version = revision.current
    setPending(true)
    setError(false)
    try {
      const loaded = await getStressDictionary()
      setDict(loaded)
      if (revision.current !== version) return
      update(applyStress(parts, loaded))
      setMode("accent")
    } catch { setError(true) } finally { setPending(false) }
  }

  function choose(i: number, position: number) {
    const part = parts[i]
    const word = marked(part.word, position)
    update(text.slice(0, part.index) + word + text.slice(part.index + part.raw.length), i)
    setMode("accent")
  }

  function nextCheck() {
    const i = checks.find(value => value > selected) ?? checks[0]
    select(i)
    const button = panel.current?.querySelector<HTMLButtonElement>('[data-word="' + i + '"]')
    button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }

  function download() {
    const link = document.createElement("a")
    link.href = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" }))
    link.download = "parallax-lyrics.txt"
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }

  return <div className={"pm-stack " + s.wrap}>
    <div className={s.columns}>
      <section className="pm-stack">
        <div className={s.bar}>
          <h3>Текст песни</h3>
          <div className="pm-actions">
            {!text && <button className={s.link} type="button" onClick={() => update(example)}>Вставить пример</button>}
            <button type="button" title="Отменить" aria-label="Отменить" disabled={!undo.length} className="pm-btn pm-icon" onClick={() => travel(false)}><Undo2 /></button>
            <button type="button" title="Повторить" aria-label="Повторить" disabled={!redo.length} className="pm-btn pm-icon" onClick={() => travel(true)}><Redo2 /></button>
          </div>
        </div>
        <textarea className={s.input} aria-label="Текст для расстановки ударений" spellCheck={false} translate="no" lang="ru"
          placeholder={"Вставьте русский текст или начните писать…\n\n[Куплет]\nНа горе старинный замок.\nНа двери висит замок."}
          value={text} onChange={e => update(e.target.value)} />
        <div className={s.bar}>
          <button type="button" className="pm-btn pm-primary" disabled={pending || !hasWords} onClick={automatic}>
            <WandSparkles />{pending ? "Загрузка словаря…" : "Расставить ударения"}
          </button>
          {text && <button className={s.link} type="button" onClick={() => update("")}>Очистить</button>}
        </div>
        {tooLong ? <p className="pm-error" role="alert">Текст длиннее 20 000 знаков. Разделите его на части, чтобы сохранить все строки.</p>
          : text && !hasWords ? <p role="status" className="pm-note">Добавьте русские слова с гласными. Команды в квадратных скобках останутся без изменений.</p>
          : <p className="pm-note">Словарь загружается при первом запуске. Текст остаётся в браузере.</p>}
        {error && <p className="pm-error" role="alert">Словарь не загрузился. Повторите попытку или расставьте ударения вручную.</p>}
      </section>
      <section className="pm-stack">
        <div className={s.bar}>
          <h3>Редактор ударений</h3>
          <div className="pm-actions" aria-live="polite">
            <span className="pm-note">Отмечено {count}</span>
            {checks.length > 0 && <button className={s.check} type="button" onClick={nextCheck}>Проверить · {checks.length}</button>}
          </div>
        </div>
        <div className={s.sheet} lang="ru" translate="no" ref={panel}>
          {!hasWords ? <div className={s.hint}>
            <span>На горе <strong>за́мок</strong>. На двери <strong>замо́к</strong>.</span>
            <span>Нажмите на гласную, чтобы поставить ударение. Выберите слово, чтобы увидеть все варианты.</span>
          </div> : parts.map((p, i) => {
            if (!p.word) return <span key={i}>{p.raw}</span>
            return <button type="button" key={i} className={s.word} data-word={i} data-check={checkSet.has(i)}
              aria-label={p.raw} aria-pressed={i === selected} onClick={e => {
                const target = e.target as HTMLElement
                if (target.dataset.vowel != null) choose(i, Number(target.dataset.vowel))
                else select(i)
              }}>
              {Array.from(p.word).map((letter, j) => isVowel(letter)
                ? <span key={j} data-vowel={j} data-stressed={p.mark === j}>
                  {letter}{p.mark === j && !/ё/i.test(letter) && acute}
                </span> : letter)}
            </button>
          })}
        </div>
        {current?.word && <div className={"pm-actions " + s.options} role="group" aria-label="Варианты ударения">
          {current.vowels.map(pos => <button key={pos} type="button" className="pm-btn"
            aria-pressed={current.mark === pos} onClick={() => choose(selected, pos)}>{marked(current.word, pos)}</button>)}
          <button type="button" className={s.link} onClick={() => choose(selected, -1)}>Без знака</button>
        </div>}
        <p className="pm-note">{checks.length
          ? "Пунктиром отмечены неоднозначные и незнакомые слова. Выберите подходящее чтение для каждого."
          : "Нажмите на гласную или выберите слово целиком. Каждое повторение можно настроить отдельно."}</p>
        <button type="button" className={s.link} disabled={!parts.some(p => p.word && p.raw.includes(acute))}
          onClick={() => { update(formatText(parts, "plain")); setMode("accent") }}>Убрать все ударения</button>
      </section>
    </div>
    <div className={s.footer}>
      <div className="pm-actions" role="group" aria-label="Формат результата">
        {modes.map(([value, name]) => <button key={value} type="button" className="pm-btn" aria-pressed={mode === value} onClick={() => setMode(value)}>{name}</button>)}
      </div>
      <div className="pm-actions">
        <button className="pm-btn" type="button" disabled={!output.trim()} onClick={download}><Download />TXT</button>
        <CopyButton className="pm-btn" value={output.trim() ? output : ""}>Копировать</CopyButton>
        {onApply && <button type="button" className="pm-btn pm-primary" disabled={!output.trim()} onClick={() => onApply(output)}>Применить к Lyrics</button>}
      </div>
    </div>
    {mode !== "accent" && output && <textarea aria-label="Результат для копирования" readOnly value={output} onFocus={e => e.currentTarget.select()} />}
    <small className={s.credit}>Данные <a href="https://www.wiktionary.org/" target="_blank" rel="noreferrer">Викисловаря</a> в обработке <a href="https://github.com/eugenysilin/russian-ukrainian-stress-data" target="_blank" rel="noreferrer">eugenysilin</a>. <a href="/stress/NOTICE.txt" target="_blank" rel="noreferrer">Адаптация словаря и лицензия CC BY-SA 4.0</a></small>
  </div>
}
