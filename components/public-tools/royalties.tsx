"use client"

import { useState } from "react"
import Link from "next/link"
import { royalties, type RoyaltyData } from "@/lib/public-tools/royalties"
import { CopyButton } from "./controls"

export default function Royalties() {
  const [mode, setMode] = useState<RoyaltyData["mode"]>("report")
  const [period, setPeriod] = useState("")
  const [currency, setCurrency] = useState("RUB")
  const [plays, setPlays] = useState({ report: "", estimate: "" })
  const [amount, setAmount] = useState("")
  const [rate, setRate] = useState("")
  const [fee, setFee] = useState("")
  const [deducted, setDeducted] = useState({ report: true, estimate: false })
  const [members, setMembers] = useState([{ name: "", share: "100" }])
  const report = mode === "report"
  const afterFees = deducted[mode]
  const result = royalties({ mode, amount, rate, plays: plays[mode], fee, afterFees, shares: members.map((m) => m.share) })
  const money = (cents: number) => (cents / 100).toLocaleString("ru-RU", { style: "currency", currency })
  const title = report ? "По отчёту" : "Прогноз"
  const output = result.net == null ? [] : [
    ["Прослушивания", plays[mode]],
    [afterFees ? "После удержаний" : "До комиссии", money(result.gross)],
    ["За прослушивание", result.perPlay === null ? "Нет прослушиваний" : result.perPlay && result.perPlay < 1e-8 ? "< 0,00000001 " + currency : result.perPlay.toLocaleString("ru-RU", { maximumFractionDigits: 8 }) + " " + currency],
    ["Комиссия", afterFees ? "Уже учтена" : money(result.deduction)],
    ...members.map((m, i) => [(m.name.trim() || "Участник " + (i + 1)) + " (" + m.share + "%)", money(result.parts[i])]),
  ]
  function updateMember(index: number, patch: Partial<typeof members[number]>) {
    setMembers(members.map((m, i) => index === i ? { ...m, ...patch } : m))
  }
  return <div className="pm-grid">
    <section className="pm-stack pm-box">
      <div className="pm-actions">
        <button type="button" className="pm-btn" aria-pressed={report} onClick={() => setMode("report")}>По отчёту</button>
        <button type="button" className="pm-btn" aria-pressed={!report} onClick={() => setMode("estimate")}>Прогноз</button>
      </div>
      <div className="pm-grid">
        <label className="pm-field">Период (по желанию)<input placeholder="Март 2026" maxLength={70} value={period} onChange={(e) => setPeriod(e.target.value)} /></label>
        <label className="pm-field">Валюта<select value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {["RUB", "USD", "EUR", "KZT", "BYN"].map((unit) => <option key={unit}>{unit}</option>)}
        </select></label>
      </div>
      <label className="pm-field">{report ? "Учтённые" : "Ожидаемые"} прослушивания
        <input inputMode="numeric" value={plays[mode]} onChange={(e) => setPlays({ ...plays, [mode]: e.target.value })} />
      </label>
      <label className="pm-field">{report ? "Начислено по отчёту" : "Ваша ставка за прослушивание"}, {currency}
        <input inputMode="decimal" value={report ? amount : rate} onChange={(e) => (report ? setAmount : setRate)(e.target.value)} />
      </label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={afterFees}
        onChange={(e) => setDeducted({ ...deducted, [mode]: e.target.checked })} />
        {report ? "Комиссия уже удержана" : "Ставка указана после комиссии"}</label>
      {!afterFees && <label className="pm-field">Комиссия, %<input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} /></label>}
      <p className="pm-note">{report ? "Возьмите сумму и прослушивания за один период из одного отчёта." : "Укажите ставку из своих данных. Если комиссии нет, введите 0%."} Валюта меняет обозначение, без конвертации.</p>
    </section>
    <section className="pm-stack pm-box">
      <h2>Доли участников</h2>
      {members.map((member, i) => <div key={i} className="pm-actions" style={{ alignItems: "end" }}>
        <label className="pm-field" style={{ flex: "1 1 7rem" }}>Участник {i + 1}
          <input value={member.name} maxLength={60} placeholder="Псевдоним" onChange={(e) => updateMember(i, { name: e.target.value })} />
        </label>
        <label className="pm-field" style={{ width: "5.5rem" }}>Доля, %
          <input inputMode="decimal" value={member.share} onChange={(e) => updateMember(i, { share: e.target.value })} />
        </label>
        {members.length > 1 && <button className="pm-btn pm-icon" type="button" aria-label={"Удалить участника " + (i + 1)}
          onClick={() => setMembers(members.filter((_, n) => n !== i))}>×</button>}
      </div>)}
      <button type="button" className="pm-btn" disabled={members.length >= 20} onClick={() => setMembers([...members, { name: "", share: "" }])}>Добавить участника</button>
      <div aria-live="polite">
        {result.net == null ? <p className="pm-note">
          {!plays[mode].trim() && !(report ? amount : rate).trim()
            ? "Введите прослушивания и " + (report ? "начисления" : "ставку") + ". Здесь появятся доход после комиссии и сумма для каждого участника."
            : result.error}
        </p> : <>
          <h3>{title}{period && " • " + period}</h3>
          <p className="pm-number">{money(result.net)}</p>
          <dl>{output.map(([label, value], i) => <div key={i} className="pm-row"><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </>}
      </div>
      {result.net != null && <div className="pm-actions">
        <CopyButton value={[title, period, "Итого " + money(result.net), ...output.map((line) => line.join(" - "))].filter(Boolean).join("\n")}>Скопировать расчёт</CopyButton>
        <Link className="pm-btn pm-primary" href="/pricing">Сравнить тарифы</Link>
      </div>}
      <p className="pm-note">Расчёт справочный, без налогов и операций с балансом. {report ? "Корректировки с отрицательной суммой сверяйте отдельно." : "Прогноз не гарантирует выплату."}</p>
    </section>
  </div>
}
