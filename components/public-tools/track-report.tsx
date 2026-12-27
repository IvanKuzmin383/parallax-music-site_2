"use client"

import { memo, useEffect, useMemo, useRef, useState } from "react"
import { Pause, Play, RotateCcw } from "lucide-react"
import type { Analysis } from "@/lib/public-tools/track-analysis"
import { matchLevels, modes, time, TrackPlayer, type Mode } from "@/lib/public-tools/track-player"
import { bands } from "@/lib/public-tools/track-spectrum"
import type { Recording } from "./track-analysis"
import { SnippetPicker } from "./track-snippets"
import styles from "./track-analysis.module.css"

const value = (n: number | null, unit = "", digits = 1) => n === null ? "нет данных" :
  Number(n.toFixed(digits)).toLocaleString("ru-RU", { maximumFractionDigits: digits }) + unit

type Listen = (start: number, end: number) => void

const Wave = memo(function Wave({ report }: { report: Analysis }) {
  const max = Math.max(.001, ...report.wave)
  const path = Array.from(report.wave, (n, i) => {
    const h = Math.max(1, Math.round(47 * n / max))
    return `M${2*i+1} ${50-h}v${2*h}`
  }).join("")
  return <svg viewBox="0 0 1080 100" preserveAspectRatio="none" aria-hidden>
    <path d={path} stroke="currentColor" strokeWidth="1.55" />
  </svg>
})

function StereoScope({ audio, position }: { audio: AudioBuffer; position: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext("2d")
    if (!ctx) return
    const left = audio.getChannelData(0), right = audio.getChannelData(1)
    const end = Math.min(left.length, Math.max(2048, Math.floor(position * audio.sampleRate)))
    ctx.clearRect(0, 0, 288, 288)
    ctx.fillStyle = "#ffffff30"
    ctx.fillRect(144, 0, 1, 288)
    ctx.fillRect(0, 144, 288, 1)
    ctx.fillStyle = "#ff627c88"
    for (let i = Math.max(0, end - 2048); i < end; i++) {
      ctx.fillRect(143 + 72 * (left[i] - right[i]), 143 - 72 * (left[i] + right[i]), 2, 2)
    }
  }, [audio, position])
  return <div className={styles.scope}>
    <canvas width={288} height={288} ref={ref} aria-label="Вектороскоп исходного стереосигнала" />
    <div><h3>Стереопанорама</h3>
      <p className="pm-note">Включите трек или переместите ползунок. Вертикальная линия означает совпадение каналов. Горизонтальная указывает на противофазу. Проверьте этот момент в моно.</p>
    </div>
  </div>
}

function WavePlayer({ main, reference, active, onChange, listenRef, scope }: {
  main: Recording; reference?: Recording; active: Recording; onChange: (other: boolean) => void
  listenRef: React.RefObject<Listen | null>; scope: boolean
}) {
  const [player] = useState(() => new TrackPlayer())
  const [position, setPosition] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [selection, setSelection] = useState<[number, number]>()
  const [mode, setMode] = useState<Mode>("Оригинал")
  const [match, setMatch] = useState(true)
  const [error, setError] = useState("")
  const report = active.report
  const gains = matchLevels(main.report, reference?.report)
  const duration = report.duration
  const currentShort = report.short[Math.min(report.short.length - 1, Math.max(0, Math.floor(position) - 2))]

  useEffect(() => () => player.close(), [player])
  useEffect(() => {
    player.pause()
    setPlaying(false)
    setSelection(undefined)
    setPosition(0)
    setMatch(true)
  }, [reference, player])

  function pause() {
    player.pause()
    setPlaying(false)
  }
  function play(start: number, end: number, track = active, preset = mode, equal = match) {
    if (start >= end) return
    const fail = () => { pause(); setError("Не удалось запустить плеер. Попробуйте ещё раз.") }
    const gain = gains && equal ? gains[track === main ? 0 : 1] : 0
    setError("")
    setPosition(start)
    setPlaying(true)
    try {
      player.play(track.audio, start, end, preset, gain, (t, done) => {
        setPosition(t)
        if (done) setPlaying(false)
      }, fail)
    } catch { fail() }
  }
  useEffect(() => {
    listenRef.current = (start, end) => { setSelection([start, end]); play(start, end) }
    return () => { listenRef.current = null }
  })
  function seek(t: number) {
    setSelection(undefined)
    setPosition(t)
    if (playing) {
      if (t >= duration) pause()
      else play(t, duration)
    }
  }
  function toggle() {
    if (playing) { pause(); return }
    const [start, end] = selection ?? [0, duration]
    play(position >= end || position < start ? start : position, end)
  }
  function switchTrack(record: Recording) {
    if (record === active) return
    const t = position >= record.audio.duration ? 0 : position
    setSelection(undefined)
    setPosition(t)
    onChange(record !== main)
    const preset = record.audio.numberOfChannels === 1 && mode === "Боковой канал" ? "Оригинал" : mode
    setMode(preset)
    if (playing) play(t, record.audio.duration, record, preset)
  }
  const pct = (t: number) => 100 * t / duration + "%"
  return <section className="pm-stack">
    {reference && <div className="pm-actions">
      <button className="pm-btn" aria-pressed={active === main} onClick={() => switchTrack(main)}>A · Мой трек</button>
      <button className="pm-btn" aria-pressed={active === reference} onClick={() => switchTrack(reference)}>B · Референс</button>
      {gains ? <label className="pm-actions pm-note">
        <input type="checkbox" checked={match} onChange={e => {
          setMatch(e.target.checked)
          if (playing) play(position, selection?.[1] ?? duration, active, mode, e.target.checked)
        }} />Выровнять громкость {match && " · " + value(gains[active === main ? 0 : 1], " дБ")}
      </label> : <span className="pm-note">Для выравнивания нужны LUFS обоих файлов</span>}
    </div>}
    <div className={styles.summary}>
      <div><small>Темп · BPM</small><strong>{report.tempo?.bpm ?? "Неясен"}</strong></div>
      <div><small>Тональность</small><strong>{report.key?.name ?? "Неясна"}</strong></div>
      <div><small>Громкость · LUFS</small><strong>{value(report.lufs)}</strong></div>
      <div><small>True Peak · дБTP</small><strong>{value(report.trueDb)}</strong></div>
    </div>
    <div className={styles.wave}>
      <Wave report={report} />
      {selection && <i style={{ left: pct(selection[0]), width: pct(selection[1] - selection[0]) }} />}
      {report.shape.sections.slice(1).map(s => <b key={s.start} style={{ left: pct(s.start) }} />)}
      {report.findings.map((f, i) => <em key={i} style={{ left: pct(f.start), width: pct(f.end - f.start) }} />)}
      <span style={{ left: pct(position) }} />
      <input type="range" min={0} max={duration} step="any" value={position} aria-label="Позиция в записи"
        aria-valuetext={time(position)} onChange={e => seek(Number(e.target.value))} />
    </div>
    <div className="pm-row">
      <div className="pm-actions">
        <button className="pm-btn pm-primary" onClick={toggle}>{playing ? <Pause /> : <Play />}{playing ? "Пауза" : "Слушать"}</button>
        <button className="pm-btn pm-icon" aria-label="К началу" onClick={() => seek(0)}><RotateCcw /></button>
        <span>{time(position)} / {time(duration)}</span>
        {selection && <button className="pm-btn" onClick={() => seek(position)}>Снять выделение</button>}
      </div>
      <label className={styles.mode}>Звучание
        <select value={mode} onChange={e => {
          const next = e.target.value as Mode
          setMode(next)
          if (playing) play(position, selection?.[1] ?? duration, active, next)
        }}>
          {modes.filter(m => active.audio.numberOfChannels === 2 || m !== "Боковой канал").map(m => <option key={m}>{m}</option>)}
        </select>
      </label>
    </div>
    <div className="pm-note">
      {currentShort != null && <>Окно 3 с · {value(currentShort, " LUFS")} · </>}
      {mode === "Оригинал" ? "Штрихи отмечают границы частей, красные метки сверху - места для проверки." :
        "Симуляция меняет только прослушивание. Измерения и экспорт относятся к исходному звуку."}
    </div>
    {error && <p role="alert" className="pm-error">{error}</p>}
    {scope && !report.mono && <StereoScope audio={active.audio} position={position} />}
  </section>
}

function Spectrum({ report: a, other: b }: { report: Analysis; other?: Analysis }) {
  const [band, setBand] = useState(0)
  const diff = b ? a.distribution[band] - b.distribution[band] : 0
  return <section className="pm-box pm-stack">
    <h2>Частотный баланс</h2>
    <p className="pm-note">Доля энергии · <span className={styles.red}>{b ? "Мой трек" : "Трек"}</span>{b && " / Референс"}</p>
    <div className={styles.spectrum}>
      {bands.map((name, i) => <button key={name} onClick={() => setBand(i)} aria-pressed={i === band}>
        <span>{name}</span>
        <span><i style={{ width: a.distribution[i] + "%" }} />
          {b && <i style={{ width: b.distribution[i] + "%" }} />}</span>
        <span>{value(a.distribution[i], "%")}{b && " / " + value(b.distribution[i], "%")}</span>
      </button>)}
    </div>
    <p className="pm-note">{bands[band]} Гц · {b && <>Разница {diff > 0 ? "+" : ""}{value(diff, " п.п.")} · </>}
      Доля бокового сигнала {value(a.bandWidth[band], "%")}{b && " / " + value(b.bandWidth[band], "%")}
    </p>
  </section>
}

function Measurements({ main, reference }: { main: Analysis; reference?: Analysis }) {
  function rows(a: Analysis) {
    return {
      "Темп": a.tempo ? a.tempo.bpm + " BPM" : "неясен",
      "Тональность": a.key?.name ?? "неясна",
      "Громкость": value(a.lufs, " LUFS"),
      "True Peak": value(a.trueDb, " дБTP"),
      "Пик": value(a.peakDb, " дБFS"),
      "RMS": value(a.rms, " дБFS"),
      "Диапазон LRA": value(a.range, " LU"),
      "Пик / RMS": value(a.crest, " дБ"),
      "Смещение DC": value(a.dc * 100, "%", 3),
      "Серии у предела": a.clips,
      "Корреляция": value(a.correlation, "", 2),
      "Доля Side": value(a.width, "%"),
      "RMS слева": value(a.mono ? null : a.gainL, " дБFS"),
      "RMS справа": value(a.gainR, " дБFS"),
      "Фон в тихих местах": value(a.pauseLevel, " дБFS"),
      "Тишина в начале": value(a.intro, " с", 2),
      "Тишина в конце": value(a.outro, " с", 2),
    }
  }
  const first = rows(main), second = reference && rows(reference)
  return <section className="pm-stack pm-box">
    <h2>Измерения исходных файлов</h2>
    <table className={styles.measures}>
      <thead><tr><th>Параметр</th><th>Мой трек</th>{second && <th>Референс</th>}</tr></thead>
      <tbody>{(Object.keys(first) as (keyof typeof first)[]).map(k =>
        <tr key={k}><td>{k}</td><td>{first[k]}</td>{second && <td>{second[k]}</td>}</tr>)}</tbody>
    </table>
    <p className="pm-note">LUFS и True Peak рассчитаны приближённо на декодированной записи. LRA показывает разброс кратковременной громкости. Для коротких фрагментов он малоинформативен. Для моно сравнение каналов недоступно.</p>
    <p className="pm-note">Фон оценивается по медиане тихих секунд ниже -50 дБFS без цифровой тишины. В них могут звучать затухания и реверберация.</p>
  </section>
}

const tabs = ["Обзор", "Измерения", "Структура", "Сниппеты"]

export function TrackReport({ main, reference }: { main: Recording; reference?: Recording }) {
  const [tab, setTab] = useState(tabs[0])
  const [other, setOther] = useState(false)
  const active = other && reference ? reference : main
  const a = active.report
  const listenRef = useRef<Listen | null>(null)
  const listen = (start: number, end: number) => listenRef.current?.(start, end)
  useEffect(() => { if (!reference) setOther(false) }, [reference])
  const advice = useMemo(() => {
    if (!reference) return null
    const differences = main.report.distribution.map((v, i) => v - reference.report.distribution[i])
    const i = differences.reduce((best, d, i) => Math.abs(d) > Math.abs(differences[best]) ? i : best, 0)
    if (main.report.silent || reference.report.silent || Math.abs(differences[i]) < 3) return null
    return "Наибольшая разница в диапазоне " + bands[i] + " Гц. В вашем треке доля энергии " +
      (differences[i] > 0 ? "выше" : "ниже") + " на " + value(Math.abs(differences[i]), " п.п.") + ". Сравните похожие части записей на одной громкости."
  }, [main, reference])
  return <>
    <WavePlayer {...{ main, reference, active, listenRef }} onChange={setOther} scope={tab === tabs[1]} />
    <div className={styles.tabs} role="group" aria-label="Раздел отчёта">
      {tabs.map(name => <button className="pm-btn" key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
    </div>
    {tab === tabs[0] && <div className="pm-grid">
      <section className="pm-box pm-stack">
        <h2>{a.findings.length ? "Что послушать" : "Результат проверки"}{reference && (other ? " · B" : " · A")}</h2>
        {!a.findings.length && <p className="pm-ok">Явных технических проблем по проверенным признакам не найдено.</p>}
        {a.tempo && <p className="pm-note">Уверенность в темпе · {a.tempo.confidence}. Проверьте также {value(a.tempo.bpm / 2)} и {value(a.tempo.bpm * 2)} BPM.</p>}
        {a.key?.alternative && <p className="pm-note">Близкий вариант тональности · {a.key.alternative}</p>}
        {advice && <p>{advice}</p>}
        <div className={styles.list}>
          {a.findings.map((f, i) => <button key={i} onClick={() => listen(f.start, f.end)}>
            <span><Play size={13} /> {time(f.start)} - {time(f.end)}</span>
            <strong>{f.title}</strong><small>{f.advice}</small>
          </button>)}
        </div>
        <p className="pm-note">Проверяем пики, границы файла, паузы и динамику. Для стерео также проверяем баланс и потери при сложении каналов. Отметки стоит подтвердить на слух.</p>
      </section>
      <Spectrum report={main.report} other={reference?.report} />
    </div>}
    {tab === tabs[1] && <Measurements main={main.report} reference={reference?.report} />}
    {tab === tabs[2] && <section className="pm-stack pm-box">
      <h2>Части записи{reference && (other ? " · B" : " · A")}</h2>
      <p className="pm-note">Границы приблизительные. Сравниваем изменения энергии, спектра и звуковысотного состава. Нажмите на часть, чтобы её услышать.</p>
      <div className={styles.parts}>
        {a.shape.sections.map(s => <button key={s.start} onClick={() => listen(s.start, s.end)}>
          <span><Play size={13} /> {time(s.start)} - {time(s.end)}</span>
          <strong>{s.name}</strong>
          {s.repeat != null && <small>Похоже на {time(s.repeat)}</small>}
        </button>)}
      </div>
    </section>}
    {tab === tabs[3] && <SnippetPicker key={active === main ? "a" : "b"} track={active} listen={listen} />}
  </>
}
