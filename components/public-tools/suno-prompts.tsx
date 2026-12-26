"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowDown, Download, RotateCcw, Save } from "lucide-react"
import { cabinetAuthHref } from "@/components/cabinet/shared/service-landing-mode"
import { AI_TRACKS_LIMITS } from "@/lib/ai-tracks-config"
import { savePrompt } from "@/lib/public-tools/prompt"
import { promptGuide } from "@/lib/public-tools/prompt-guide"
import {
  checks, examples, finalText, makeSong, outputNames, readDraft, renderPrompt, schedule, storageKey, textFile,
  type Draft, type OutputKey, type Song,
} from "@/lib/public-tools/prompt-arrangement"
import { parseTempo } from "@/lib/public-tools/tempo"
import { CopyButton } from "./controls"
import { clockTime, Sequence } from "./suno-sections"
import { Setup, Voices, Band, Exclusions } from "./suno-sound"
import styles from "./suno-prompts.module.css"

const panels = ["Основа", "Голос", "Группа", "Части", "Исключить"] as const
const limits = { style: AI_TRACKS_LIMITS.styleMax, lyrics: AI_TRACKS_LIMITS.lyricsMax, idea: AI_TRACKS_LIMITS.ideaMax }
const targets: OutputKey[] = ["style", "style", "style", "lyrics", "exclude"]
const outputKeys = Object.keys(outputNames) as OutputKey[]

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
  const [selected, select] = useState(1)
  const [panel, setPanel] = useState(0)
  const [tab, setTab] = useState<OutputKey>("style")
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const [dirty, setDirty] = useState(false)
  const { song, edits } = draft
  const generated = renderPrompt(song)
  const output = finalText(generated, edits)
  const manual = edits[tab]
  const issues = checks(song, output)
  const guide = promptGuide(song, output)
  const timing = schedule(song)
  const invalid = !!song.bpm && !parseTempo(song.bpm)
  const instrumental = song.voice === "Без вокала"
  const canSend = output.idea.trim() && output.idea.length <= limits.idea && (!invalid || edits.idea)

  function change(next: Draft) {
    setDraft(next)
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
    select(1)
    setPanel(0)
    setTab("style")
    setDirty(false)
  }
  function edit(text: string) {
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

  return <div className="pm-stack">
    <div className={styles.barTitle}>
      <h2>Начните с примера</h2>
      <span className="pm-note">Частей {song.sections.length} · Тактов {timing.bars}{timing.seconds !== null && " · ≈ " + clockTime(timing.seconds)}</span>
    </div>
    <div className={styles.chips}>
      {examples.map((example, i) => <button key={example.genre} className={styles.chip} type="button"
        aria-pressed={song.genre === example.genre} onClick={() => replace({ song: makeSong(i), edits: {} })}>{example.genre}</button>)}
      <a className={styles.jump} href="#suno-result">К результату <ArrowDown size={16} aria-hidden /></a>
    </div>
    <div className={styles.layout}>
      <section className="pm-box pm-stack" aria-label="Настройки песни">
        <div className={styles.tabs}>
          {panels.map((label, i) => <button key={label} type="button" aria-pressed={panel === i}
            onClick={() => { setPanel(i); setTab(targets[i]) }}>{label}</button>)}
        </div>
        {panel === 0 && <Setup song={song} update={update} />}
        {panel === 1 && <Voices song={song} update={update} />}
        {panel === 2 && <Band song={song} update={update} />}
        {panel === 3 && <Sequence song={song} update={update} selected={selected} select={select} />}
        {panel === 4 && <Exclusions song={song} update={update} />}
        <div className={styles.chips}>
          <button type="button" className={styles.chip} onClick={() => store("save")}><Save size={16} aria-hidden />Сохранить</button>
          <button type="button" className={styles.chip} onClick={() => store("load")}>Восстановить</button>
          <button type="button" className={styles.chip} onClick={() => replace({ song: makeSong(), edits: {} })}><RotateCcw size={15} aria-hidden />Сброс</button>
        </div>
        <p className="pm-note">В браузере хранится только последний сохранённый черновик. <button className={styles.link} type="button" onClick={() => store("delete")}>Удалить копию</button></p>
        {notice && <p className="pm-note" role="status">{notice}</p>}
      </section>
      <section className={"pm-box pm-stack " + styles.result} id="suno-result" aria-label="Готовые поля">
        <div className={styles.barTitle}>
          <h2>Ваш промпт</h2>
          <span className="pm-note">{tab === "exclude" ? "Исключений " + output.exclude.split(",").filter(s => s.trim()).length :
            output[tab].length + " / " + limits[tab]}</span>
        </div>
        <div className={styles.tabs}>
          {outputKeys.map(id => <button type="button" aria-pressed={tab === id} key={id} onClick={() => setTab(id)}>
            {outputNames[id]}{edits[id] && <span aria-label="Изменено вручную"> *</span>}
          </button>)}
        </div>
        <textarea value={output[tab]} maxLength={200000} aria-label={"Текст " + outputNames[tab]} rows={tab === "lyrics" ? 11 : 6}
          onChange={e => edit(e.target.value)} placeholder={tab === "exclude" ? "Выберите исключения или введите их здесь" : "Введите свой текст"} />
        {manual && <div className={styles.editPart}>
          <p className="pm-note">Это поле изменено вручную и больше не обновляется автоматически.</p>
          <details className={styles.details}>
            <summary>Показать вариант по настройкам</summary>
            <p className={styles.preview}>{generated[tab] || "Поле будет пустым"}</p>
            <button type="button" className="pm-btn" onClick={() => edit(generated[tab])}>Вернуть автоматический текст</button>
          </details>
        </div>}
        {invalid && <p className="pm-error">Исправьте темп во вкладке «Основа». Сейчас BPM пропущен.</p>}
        <div className="pm-actions">
          <CopyButton className="pm-btn pm-primary" value={output[tab]}>Копировать {tab === "idea" ? "идею" : outputNames[tab]}</CopyButton>
          <CopyButton value={textFile(output)}>Всё</CopyButton>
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
        <div className={styles.studio}>
          <h3>Продолжить в Parallax</h3>
          <p className="pm-note">В кабинет передаётся только поле «Идея». После входа его можно добавить в черновик в течение 30 минут. Создание музыки оплачивается отдельно.</p>
          {edits.idea && <p className="pm-note">Будет передана идея с ручными правками{edits.idea.instrumental ? " без вокала" : " с вокалом"}.</p>}
          {output.idea.length > limits.idea && <p className="pm-error">Сократите идею до {limits.idea} символов.</p>}
          <button type="button" className="pm-btn" disabled={!canSend} onClick={studio}>Открыть в студии Parallax</button>
          {error && <p role="alert" className="pm-error">{error}</p>}
        </div>
      </section>
    </div>
  </div>
}
