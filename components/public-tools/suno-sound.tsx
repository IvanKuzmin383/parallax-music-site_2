"use client"

import { useState } from "react"
import { Plus, X } from "lucide-react"
import { maxInstruments, type Song } from "@/lib/public-tools/prompt-arrangement"
import { recommendations } from "@/lib/public-tools/prompt-guide"
import { suggestSound } from "@/lib/public-tools/suno-suggestions"
import {
  deliveries, excludes, instruments, languages, moods, phrasing, production, roles, singers, styles as genres, timbres,
} from "@/lib/public-tools/prompt-palette"
import { parseTempo } from "@/lib/public-tools/tempo"
import styles from "./suno-prompts.module.css"

export type SongEditor = { song: Song; update: (patch: Partial<Song>) => void }
type Option = { label: string; value: string; set: (value: string) => void; options: string[] }

export function Choice({ label, options, value, set, empty }: Option & { empty?: string }) {
  return <label className="pm-field">{label}
    <select value={value} onChange={event => set(event.target.value)}>
      {empty && <option value="">{empty}</option>}
      {options.map(item => <option key={item}>{item}</option>)}
    </select>
  </label>
}

function Suggest({ label, options, value, set, id, placeholder }: Option & { id: string; placeholder?: string }) {
  return <label className="pm-field">{label}
    <input list={id} maxLength={120} value={value} onChange={e => set(e.target.value)} placeholder={placeholder} autoComplete="off" />
    <datalist id={id}>{options.map(option => <option value={option} key={option} />)}</datalist>
  </label>
}

function toggle(items: string[], item: string) {
  return items.includes(item) ? items.filter(v => v !== item) : [...items, item]
}

function Chips({ options, values, onToggle, full }: {
  options: string[]
  values: string[]
  onToggle: (item: string) => void
  full?: boolean
}) {
  return <div className={styles.chips}>
    {options.map(item => <button key={item} type="button" className={styles.chip} aria-pressed={values.includes(item)}
      onClick={() => onToggle(item)} disabled={full && !values.includes(item)}>{item}</button>)}
  </div>
}

const keys = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"].flatMap(note => [note + " minor", note + " major"])
const genresList = Object.keys(genres)
function SoundSuggestion({ song, update }: SongEditor) {
  const suggestion = suggestSound(song)
  if (!suggestion) return null
  const { genres, patch } = suggestion
  const applied = song.bpm === patch.bpm &&
    (!patch.timbre || (song.timbre === patch.timbre && song.delivery === patch.delivery)) &&
    patch.band.length === song.band.length && patch.band.every((part, i) => part.name === song.band[i].name)
  return <details className={styles.details}>
    <summary>Подобрать звучание · {patch.bpm} BPM</summary>
    <div className="pm-stack">
      <p>Вариант для «{genres}» · {patch.bpm} BPM</p>
      <p>{patch.band.map(part => part.name).join(", ")}</p>
      {patch.timbre && <p>Тембр «{patch.timbre}», манера «{patch.delivery}»</p>}
      <p className="pm-note">{patch.timbre
        ? "Заменит темп, состав инструментов, тембр и манеру вокала."
        : "Заменит темп и состав инструментов. Вокал останется выключенным."} Структура и слова сохранятся.</p>
      <button type="button" className="pm-btn" disabled={applied} onClick={() => update(patch)}>
        {applied ? "Звучание применено" : "Применить звучание"}
      </button>
    </div>
  </details>
}

export function Setup({ song, update }: SongEditor) {
  const moodsList = song.mood.split(",").map(s => s.trim()).filter(Boolean)
  const bpm = parseTempo(song.bpm)
  return <div className="pm-stack">
    <div className={styles.pair}>
      <Suggest label="Основной жанр" options={genresList} id="suno-main" value={song.genre} set={genre => update({ genre })} placeholder="Например, indie pop" />
      <Suggest label="Второй жанр" options={genresList.filter(g => g !== song.genre)} id="suno-alt" value={song.blend} set={blend => update({ blend })} placeholder="Например, synthwave" />
    </div>
    <details className={styles.details}>
      <summary>Все жанры · {genresList.length}</summary>
      <Chips options={genresList} values={[song.genre]} onToggle={genre => update({ genre })} />
    </details>
    <SoundSuggestion song={song} update={update} />
    <label className="pm-field">Настроение
      <input maxLength={120} value={song.mood} onChange={e => update({ mood: e.target.value })} placeholder="Например, intimate, dreamy" />
    </label>
    <Chips options={Object.keys(moods)} values={moodsList} onToggle={item => update({ mood: toggle(moodsList, item).join(", ") })}
      full={song.mood.length + 20 > 120} />
    <div className={styles.pair}>
      <label className="pm-field">Темп, BPM
        <input minLength={0} maxLength={7} inputMode="decimal" value={song.bpm} onChange={e => update({ bpm: e.target.value })} placeholder="Не задан" />
      </label>
      <Choice label="Тональность" options={keys} value={song.key} set={key => update({ key })} empty="Не задавать" />
    </div>
    {song.bpm && !bpm && <p className="pm-error" role="alert">Укажите от 20 до 400 BPM или оставьте поле пустым.</p>}
    <input type="range" min={20} max={400} value={bpm ?? 120} aria-label="Изменить темп" onChange={e => update({ bpm: e.target.value })} />
    <div className={styles.row}>
      <label className="pm-field">Размер
        <select value={song.beats} onChange={e => update({ beats: e.target.value === "3" ? 3 : 4 })}>
          <option value="4">4/4</option><option value="3">3/4</option>
        </select>
      </label>
      <label className={styles.switch}>
        <input type="checkbox" checked={song.printTempo} onChange={e => update({ printTempo: e.target.checked })} />
        Добавлять BPM в промпт
      </label>
    </div>
    <label className="pm-field">Тема и детали для студии Parallax
      <textarea rows={2} maxLength={480} value={song.theme} onChange={e => update({ theme: e.target.value })} placeholder="Например, a train ride home at sunrise" />
    </label>
    <p className="pm-note">Тема попадёт только в идею для студии Parallax. Для Suno выберите параметры из списка или введите свои на английском. Знакомые музыкальные фразы переведём, остальные отметим для уточнения. Слова песни останутся на вашем языке.</p>
  </div>
}

export function Voices({ song, update }: SongEditor) {
  return <div className="pm-stack">
    <h3>Вокал</h3>
    <Chips options={Object.keys(singers)} values={[song.voice]} onToggle={voice => update({ voice })} />
    {song.voice === "Без вокала" ? <p className="pm-note">Промпт будет инструментальным. Строки песни останутся в конструкторе на случай, если вы вернёте вокал.</p> : <>
      <div className={styles.pair}>
        <Suggest label="Язык песни" id="suno-language" options={Object.keys(languages)} value={song.language} set={language => update({ language })} placeholder="Например, Russian" />
        <Choice label="Тембр" options={Object.keys(timbres)} value={song.timbre} set={timbre => update({ timbre })} empty="Не задавать" />
      </div>
      <Choice label="Манера" options={Object.keys(deliveries)} value={song.delivery} set={delivery => update({ delivery })} empty="Не задавать" />
      <Choice label="Фразировка" options={Object.keys(phrasing)} value={song.phrasing} set={phrasing => update({ phrasing })} empty="Не задавать" />
      <label className="pm-field">Пожелания к исполнению
        <textarea value={song.vocalNotes} maxLength={240} rows={2} onChange={e => update({ vocalNotes: e.target.value })} placeholder="Например, sing in unison on the final line" />
      </label>
      <p className="pm-note">Выберите куплет или припев на шкале песни, чтобы настроить голос и подачу этой партии. {song.voice === "Дуэт" && "В дуэте можно распределить партии автоматически."}</p>
      <button type="button" className="pm-btn" onClick={() => update({
        exclusions: [...new Set([...song.exclusions, "Импровизации", "Гул голосом", "Бэк-вокал"])],
      })}>Добавить в Exclude лишние голоса, гул и импровизации</button>
    </>}
  </div>
}

export function Band({ song, update }: SongEditor) {
  const [custom, setCustom] = useState("")
  const [group, setGroup] = useState("Струны")
  const full = song.band.length >= maxInstruments
  const bandNames = song.band.map(s => s.name)
  const suggestions = recommendations(song)
  const canAdd = !full && custom.trim() && !bandNames.some(name => name.toLowerCase() === custom.trim().toLowerCase())
  function choose(name: string) {
    if (bandNames.includes(name)) update({ band: song.band.filter(s => s.name !== name) })
    else if (!full) update({ band: [...song.band, { name, role: "" }] })
  }
  return <div className="pm-stack">
    <h3>Партии инструментов</h3>
    {song.band.map((part, i) => <div key={part.name} className={styles.player}>
      <span>{part.name}</span>
      <select aria-label={"Роль инструмента " + part.name} value={part.role} onChange={e => {
        update({ band: song.band.map((p, index) => index === i ? { ...p, role: e.target.value } : p) })
      }}>
        <option value="">Роль</option>
        {Object.keys(roles).map(role => <option key={role}>{role}</option>)}
      </select>
      <button type="button" className={styles.icon} onClick={() => choose(part.name)} aria-label={"Убрать " + part.name}><X size={17} /></button>
    </div>)}
    {full && <p className="pm-note">В составе до {maxInstruments} инструментов.</p>}
    {!full && suggestions.map(({ genre, picks }) => <section key={genre} className={styles.suggestions} aria-label={"Идеи для жанра " + genre}>
      <h3>Добавить в стиле «{genre}»</h3>
      <div className={styles.chips}>
        {picks.map(name => <button key={name} type="button" className={styles.chip} onClick={() => choose(name)}
          aria-label={"Добавить " + name}><Plus size={14} aria-hidden />{name}</button>)}
      </div>
    </section>)}
    <Choice label="Группа инструментов" options={Object.keys(instruments)} value={group} set={setGroup} />
    <Chips options={Object.keys(instruments[group])} values={bandNames} onToggle={choose} full={full} />
    <form className={styles.row} onSubmit={e => {
      e.preventDefault()
      if (canAdd) { choose(custom.trim()); setCustom("") }
    }}>
      <label className="pm-field">Свой инструмент
        <input maxLength={120} value={custom} onChange={e => setCustom(e.target.value)} placeholder="Например, muted trumpet" />
      </label>
      <button disabled={!canAdd} type="submit" className="pm-btn"><Plus size={16} aria-hidden /> Добавить</button>
    </form>
    <h3>Ритм, пространство и фактура</h3>
    <Chips options={Object.keys(production)} values={song.production} onToggle={item => update({ production: toggle(song.production, item) })} />
    <label className="pm-field">Дополнения к Style
      <textarea rows={2} maxLength={360} value={song.notes} onChange={e => update({ notes: e.target.value })} placeholder="Например, dry drums, warm tape saturation" />
    </label>
  </div>
}

export function Exclusions({ song, update }: SongEditor) {
  return <div className="pm-stack">
    <h3>Что убрать из звучания</h3>
    <Chips options={Object.keys(excludes)} values={song.exclusions} onToggle={item => update({ exclusions: toggle(song.exclusions, item) })} />
    <label className="pm-field">Свои исключения
      <textarea rows={3} maxLength={480} value={song.extraExclusions} placeholder="Например, crowd noise, vocal ad-libs" onChange={e => update({ extraExclusions: e.target.value })} />
    </label>
    <p className="pm-note">Эти подсказки попадут в Exclude. Проверьте, чтобы один и тот же инструмент не был одновременно в составе и в исключениях.</p>
    <button className="pm-btn" type="button" disabled={!song.exclusions.length && !song.extraExclusions}
      onClick={() => update({ exclusions: [], extraExclusions: "" })}>Снять выбранные исключения</button>
  </div>
}
