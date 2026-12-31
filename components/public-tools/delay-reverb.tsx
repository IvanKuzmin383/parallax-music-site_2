"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { noteTime, parseTempo, reverbTimes, rhythms, subdivisions } from "@/lib/public-tools/tempo"
import { CopyButton, TempoInput } from "./controls"

function time(ms: number, label: string) {
  const value = String(+ms.toFixed(2))
  return <CopyButton value={value} className="pm-btn pm-time" label={"Копировать " + label + ", " + value + " мс"}>
    {value.replace(".", ",")}
  </CopyButton>
}

export default function DelayReverb() {
  const [raw, setRaw] = useState("120")
  const [pre, setPre] = useState(64)
  const [beats, setBeats] = useState(4)
  useEffect(() => {
    const value = new URLSearchParams(location.search).get("bpm")
    if (value && parseTempo(value)) setRaw(value)
  }, [])
  const bpm = parseTempo(raw)
  const tail = bpm && reverbTimes(bpm, beats, pre)
  return <div className="pm-stack">
    <div className="pm-actions" style={{ justifyContent: "space-between" }}>
      <TempoInput value={raw} onChange={setRaw} />
      <Link className="pm-btn" href="/tools/bpm">Узнать BPM по файлу</Link>
    </div>
    {bpm && tail ? <div className="pm-grid pm-effects">
      <section className="pm-box pm-stack">
        <h2>Дилей, мс</h2>
        <p className="pm-note">Нажмите на число, чтобы скопировать миллисекунды. Под ним указана частота LFO в Гц.</p>
        <table className="pm-table">
          <thead><tr><th>Нота</th>{Object.keys(rhythms).map((name) => <th key={name}>{name}</th>)}</tr></thead>
          <tbody>{subdivisions.map((n) => <tr key={n}>
            <th scope="row">1/{n}</th>
            {Object.entries(rhythms).map(([name, factor]) => {
              const { ms, hz } = noteTime(bpm, n, factor)
              return <td key={name} data-emphasis={((n === 4 || n === 8) && factor === 1) || (n === 8 && factor === 1.5) || undefined}>{time(ms, name + " 1/" + n)}
                <small>{String(+hz.toFixed(3)).replace(".", ",")}</small>
              </td>
            })}
          </tr>)}</tbody>
        </table>
      </section>
      <section className="pm-box pm-stack">
        <h2>Реверберация</h2>
        <label className="pm-field">Длина с учётом задержки
          <select value={beats} onChange={(e) => setBeats(Number(e.target.value))}>
            {[[1, "Четверть"], [2, "Половина такта"], [4, "1 такт"], [8, "2 такта"], [16, "4 такта"]].map(([n, name]) =>
              <option key={n} value={n}>{name} (4/4)</option>)}
          </select>
        </label>
        <label className="pm-field">Задержка до начала отражений
          <select value={pre} onChange={(e) => setPre(Number(e.target.value))}>
            {[128, 64, 32, 16, 8].map((n) => <option key={n} value={n}>1/{n}</option>)}
          </select>
        </label>
        <dl aria-live="polite">
          {([["Pre-delay", tail.pre], ["Decay", tail.decay], ["Всего", tail.total]] as const).map(([label, ms]) =>
            <div className="pm-row" key={label}><dt>{label}, мс</dt><dd>{time(ms, label)}</dd></div>)}
        </dl>
        <p className="pm-note">Вычитаем pre-delay из общей длины. Начните с этих значений и послушайте, успевает ли хвост стихнуть к следующей фразе.</p>
      </section>
    </div> : null}
  </div>
}
