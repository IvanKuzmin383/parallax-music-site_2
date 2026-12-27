"use client"

import { useState } from "react"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import { ArrowDown, ArrowUp, Download, Redo2, RotateCcw, Save, Undo2 } from "lucide-react"
import { cabinetAuthHref } from "@/components/cabinet/shared/service-landing-mode"
import { AI_TRACKS_LIMITS } from "@/lib/ai-tracks-config"
import { savePrompt } from "@/lib/public-tools/prompt"
import { promptGuide } from "@/lib/public-tools/prompt-guide"
import {
  checks, compilePrompt, examples, finalText, makeSong, outputNames, readDraft, storageKey, textFile,
  type Draft, type OutputKey, type Song,
} from "@/lib/public-tools/prompt-arrangement"
import { parseTempo } from "@/lib/public-tools/tempo"
import { CopyButton } from "./controls"
import home from "@/components/home/home-showcase.module.css"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { SectionEditor, Sequence } from "./suno-sections"
import { Setup, Voices, Band, Exclusions } from "./suno-sound"
import styles from "./suno-prompts.module.css"

const panels = ["Секция", "Основа", "Вокал", "Инструменты", "Исключить"] as const
const WordStress = dynamic(() => import("./word-stress"))
type Snapshot = { draft: Draft; selected: number }
const limits = { style: AI_TRACKS_LIMITS.styleMax, lyrics: AI_TRACKS_LIMITS.lyricsMax, idea: AI_TRACKS_LIMITS.ideaMax }

function download(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }))
  const link = document.createElement("a")
  link.href = url
  link.download = "parallax-prompt.txt"
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export default function SunoPrompts() {
  const router = useRouter()
  const [draft, setDraft] = useState<Draft>(() => ({ song: makeSong(), edits: {} }))
  const [selected, select] = useState(() => draft.song.sections.find(s => s.kind === "Куплет")?.id ?? 1)
  const [past, setPast] = useState<Snapshot[]>([])
  const [future, setFuture] = useState<Snapshot[]>([])
  const [panel, setPanel] = useState(0)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const [dirty, setDirty] = useState(false)
  const [stressOpen, setStressOpen] = useState(false)
  const { song, edits } = draft
  const { output: generated, untranslated, tags } = compilePrompt(song)
  const output = finalText(generated, edits)
  const issues = checks(song, output)
  const guide = promptGuide(song, output)
  const active = song.sections.findIndex(s => s.id === selected)
  const chooseSection = (id: number) => { select(id); setPanel(0) }
  const editor = { song, update, selected, select: chooseSection }
  const invalid = !!song.bpm && !parseTempo(song.bpm)
  const instrumental = song.voice === "Без вокала"
  const canSend = output.idea.trim() && output.idea.length <= limits.idea && (!invalid || edits.idea)

  function change(next: Draft) {
    setPast([...past.slice(-39), { draft, selected }])
    setFuture([])
    setDraft(next)
    setNotice("")
    setError("")
    setDirty(true)
  }
  function travel(forward: boolean) {
    const stack = forward ? future : past
    const next = stack.at(-1)
    if (!next) return
    const here = { draft, selected }
    setPast(forward ? [...past, here] : past.slice(0, -1))
    setFuture(forward ? future.slice(0, -1) : [...future, here])
    setDraft(next.draft)
    chooseSection(next.selected)
    setNotice("")
    setError("")
    setDirty(true)
  }
  function update(patch: Partial<Song>) {
    change({ edits, song: { ...song, ...patch } })
  }
  function replace(next: Draft) {
    if (dirty && !window.confirm("Заменить текущие настройки, текст частей и ручные правки?")) return
    change(next)
    chooseSection(next.song.sections.find(s => s.kind === "Куплет")?.id ?? next.song.sections[0].id)
    setDirty(false)
  }
  function edit(tab: OutputKey, text: string) {
    const manual = edits[tab]
    const override = text === generated[tab] ? undefined : { text, instrumental: manual?.instrumental ?? instrumental }
    change({ song, edits: { ...edits, [tab]: override } })
  }
  function store(action: "save" | "load" | "delete") {
    try {
      if (action === "save") {
        localStorage.setItem(storageKey, JSON.stringify(draft))
        setNotice("Черновик сохранён в этом браузере.")
        setDirty(false)
      } else if (action === "load") {
        const previous = readDraft(localStorage.getItem(storageKey))
        if (previous) replace(previous)
        else setNotice("Сохранённый черновик не найден или повреждён.")
      } else if (window.confirm("Удалить сохранённую копию из браузера?")) {
        localStorage.removeItem(storageKey)
        setNotice("Сохранённая копия удалена.")
        setDirty(true)
      }
    } catch { setNotice("Хранилище браузера недоступно. Скачайте текст в файле TXT.") }
  }
  function studio() {
    if (!savePrompt(output.idea, edits.idea?.instrumental ?? instrumental)) {
      setError("Не удалось сохранить идею. Скопируйте её и вставьте в студии вручную.")
      return
    }
    router.push(cabinetAuthHref("/cabinet/ai/tracks"))
  }

  function field(key: OutputKey, rows: number) {
    const manual = edits[key]
    const extra = untranslated.filter(item => item.field === key)
    const value = output[key]
    const title = outputNames[key]
    return <div className={styles.output}>
      <div className={styles.barTitle}>
        <div className={styles.chips}>
          <h3 lang="en">{title}</h3>
          <span className="pm-note">{key === "exclude" ? value.split(",").filter(s => s.trim()).length : value.length + " / " + limits[key]}</span>
        </div>
        <div className={styles.chips}>
          {key === "lyrics" && <Dialog open={stressOpen} onOpenChange={setStressOpen}>
            <DialogTrigger asChild><button type="button" className={styles.chip}>Ударения</button></DialogTrigger>
            <DialogContent className={home.page + " max-h-[90dvh] overflow-y-auto sm:max-w-4xl p-4"}>
              <DialogHeader>
                <DialogTitle>Ударения в тексте</DialogTitle>
                <DialogDescription>После применения изменится ручная версия Lyrics. Текст секций останется прежним.</DialogDescription>
              </DialogHeader>
              <div className="pm-tools-page" style={{ width: "100%", padding: 0 }}>
                <div className="pm-workbench ym-hide-content">
                  <WordStress initialText={value} onApply={result => { edit("lyrics", result); setStressOpen(false) }} />
                </div>
              </div>
            </DialogContent>
          </Dialog>}
          <CopyButton className={styles.chip} value={value}>Копировать {title}</CopyButton>
        </div>
      </div>
      <textarea value={value} maxLength={200000} aria-label={"Текст " + title} rows={rows}
        translate="no" lang={key === "lyrics" ? undefined : "en"} spellCheck={false} onChange={e => edit(key, e.target.value)}
        placeholder={key === "exclude" ? "Выберите исключения или добавьте их на английском" : "Введите свой текст"} />
      {manual ? <div className={styles.manual}>
        Ручная версия {title}. Изменения настроек в неё не попадут.{" "}
        <button type="button" className={styles.link} onClick={() => edit(key, generated[key])}>Вернуть автосборку</button>
        <details className={styles.details}>
          <summary>Посмотреть автоматическую версию</summary>
          <p className={styles.preview} translate="no">{generated[key] || "Поле будет пустым"}</p>
        </details>
      </div> : extra.length > 0 && <div role="status" className={styles.manual}>
        Эти фразы остались в настройках и не вошли в {title}. Введите их на английском.
        <ul>{extra.map(({label, text}, i) => <li key={i}>{label} · «{text}»</li>)}</ul>
      </div>}
      {manual && /\p{Script=Cyrillic}/u.test(key === "lyrics" ? value.match(/\[[^\]\n]+\]/g)?.join("") ?? "" : value) &&
        <p className={styles.manual}>В ручных инструкциях есть кириллица. При копировании ваш вариант сохранится без изменений.</p>}
    </div>
  }

  return <div className="pm-stack" id="suno-composer">
    <Sequence {...editor}>
      <div className={styles.history}>
        <button type="button" className="pm-btn pm-icon" title="Отменить правку" aria-label="Отменить правку" disabled={!past.length} onClick={() => travel(false)}><Undo2 /></button>
        <button type="button" className="pm-btn pm-icon" title="Вернуть правку" aria-label="Вернуть правку" disabled={!future.length} onClick={() => travel(true)}><Redo2 /></button>
      </div>
      <a className={styles.jump} href="#suno-result">Промпт <ArrowDown size={15} aria-hidden /></a>
      <CopyButton className={styles.jump} value={textFile(output)}>Копировать всё</CopyButton>
    </Sequence>
    <div className={styles.layout}>
      <section className="pm-box pm-stack" aria-label="Настройки песни">
        <div className={styles.tabs}>
          {panels.map((label, i) => <button key={label} type="button" aria-pressed={panel === i}
            onClick={() => setPanel(i)}>{label}</button>)}
        </div>
        {panel === 0 && <>
          <div className={styles.tag} translate="no" lang="en">{tags[active < 0 ? 0 : active]}</div>
          {edits.lyrics && <p className={styles.manual}>В Lyrics действует ручная версия.{" "}
            <button type="button" className={styles.link} onClick={() => edit("lyrics", generated.lyrics)}>Собрать Lyrics из секций</button>
          </p>}
          <SectionEditor {...editor} />
        </>}
        {panel === 1 && <>
          <div className={styles.presets}>
            <strong>Примеры</strong>
            {examples.map((example, i) => <button key={example.genre} className={styles.chip} type="button"
              aria-pressed={song.genre === example.genre} onClick={() => replace({ song: makeSong(i), edits: {} })}>{example.genre}</button>)}
          </div>
          <Setup song={song} update={update} />
        </>}
        {panel === 2 && <Voices song={song} update={update} />}
        {panel === 3 && <Band song={song} update={update} />}
        {panel === 4 && <Exclusions song={song} update={update} />}
        <div className={styles.chips}>
          <button type="button" className={styles.chip} onClick={() => store("save")}><Save size={16} aria-hidden />Сохранить</button>
          <button type="button" className={styles.chip} onClick={() => store("load")}>Восстановить</button>
          <button type="button" className={styles.chip} onClick={() => replace({ song: makeSong(), edits: {} })}><RotateCcw size={15} aria-hidden />Сброс</button>
        </div>
        <p className="pm-note">В браузере хранится последний сохранённый черновик. <button className={styles.link} type="button" onClick={() => store("delete")}>Удалить копию</button></p>
        {notice && <p className="pm-note" role="status">{notice}</p>}
      </section>
      <section className={"pm-box pm-stack " + styles.result} id="suno-result" aria-label="Готовые поля">
        <div className={styles.barTitle}>
          <h2>Промпт для Suno</h2>
          <span className={styles.english}>Инструкции · EN</span>
          <a className={styles.jump} href="#suno-composer">К секциям <ArrowUp size={15} aria-hidden /></a>
        </div>
        {field("style", 4)}
        {field("lyrics", 9)}
        <label className={styles.switch}>
          <input type="checkbox" checked={song.printBars !== false} onChange={e => update({printBars: e.target.checked})} />
          Добавлять число тактов в теги Lyrics
        </label>
        {field("exclude", 2)}
        {invalid && <p className="pm-error">Исправьте темп во вкладке «Основа». Сейчас BPM пропущен.</p>}
        <div className="pm-actions">
          <CopyButton className="pm-btn pm-primary" value={textFile(output)}>Копировать всё для Suno</CopyButton>
          <button className="pm-btn" type="button" onClick={() => download(textFile(output))}><Download size={16} aria-hidden /> TXT</button>
        </div>
        {issues.length > 0 && <ul className={styles.issues}>
          {issues.map(issue => <li key={issue}>{issue}</li>)}
        </ul>}
        <details className={styles.details}>
          <summary>Разбор промпта и советы для текста</summary>
          <div className={styles.review}>
            {!!guide.core.length && <div>
              <h3>Основа звучания</h3>
              <p>{guide.core.join(" · ")}</p>
            </div>}
            {!!guide.wishes.length && <div className={styles.wishes}>
              <h3>Пожелания к исполнению</h3>
              <p>{guide.wishes.join(" · ")}</p>
              <p className="pm-note">Эти детали могут меняться от версии к версии. Сравните их на слух.</p>
            </div>}
            <h3>Работа с Lyrics</h3>
            {guide.tips.map(tip => <p key={tip} className="pm-note">{tip}</p>)}
          </div>
        </details>
        <p className="pm-note">В Suno вставьте Style, Lyrics и Exclude в соответствующие поля. Темп, длительность и манера исполнения служат ориентирами.</p>
        <details className={styles.studio}>
          <summary>Отдельная идея для студии Parallax</summary>
          <div>
            {field("idea", 6)}
            <p className="pm-note">В кабинет передаётся только поле «Идея». После входа его можно добавить в черновик в течение 30 минут. Создание музыки оплачивается отдельно.</p>
            {edits.idea && <p className="pm-note">Будет передана идея с ручными правками{edits.idea.instrumental ? " без вокала" : " с вокалом"}.</p>}
            {output.idea.length > limits.idea && <p className="pm-error">Сократите идею до {limits.idea} символов.</p>}
            <button type="button" className="pm-btn" disabled={!canSend} onClick={studio}>Открыть в студии Parallax</button>
            {error && <p role="alert" className="pm-error">{error}</p>}
          </div>
        </details>
      </section>
    </div>
  </div>
}
