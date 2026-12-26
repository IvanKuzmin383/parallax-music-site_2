"use client"

import { Trash2 } from "lucide-react"
import { recommendStem, roleNames, type MasterParams, type Role, type Stem, type StemParams } from "@/lib/public-tools/stem-engine"
import { decibels, Spectrum, type useTransport } from "./stem-monitor"
import css from "./stem-mixer.module.css"

type Player = ReturnType<typeof useTransport>

function Fader({ label, min, max, value, onChange, unit = "дБ", disabled }: {
  label: string; min: number; max: number; value: number; unit?: string; disabled?: boolean
  onChange: (value: number) => void
}) {
  const display = unit === "панорама" ? (value ? Math.abs(value) + (value > 0 ? " П" : " Л") : "Центр") :
    (value > 0 && min < 0 ? "+" : "") + value + " " + unit
  return <label className={css.fader}>
    <span>{label}</span>
    <input type="range" min={min} max={max} step={unit === "дБ" ? .1 : 1}
      value={value} aria-label={label} aria-valuetext={display} disabled={disabled}
      onChange={(e) => onChange(e.currentTarget.valueAsNumber)} />
    <span aria-hidden>{display}</span>
  </label>
}

export function Console({ track, master, player, update, adjust, remove, resetMaster }: {
  track: Stem
  master: MasterParams
  player: Player
  update: (patch: Partial<Stem>, group?: string) => void
  adjust: (key: keyof MasterParams, value: number) => void
  remove: () => void
  resetMaster: () => void
}) {
  const band = (key: keyof StemParams, label: string, min = -12, max = 12, unit = "дБ") =>
    <Fader value={track.params[key]} {...{ label, min, max, unit }}
      disabled={key === "width" && track.audio.numberOfChannels === 1}
      onChange={(value) => update({ params: { ...track.params, [key]: value } }, track.id + "." + key)} />
  const masterBand = (key: keyof MasterParams, label: string, min = -12, max = 12) =>
    <Fader value={master[key]} {...{ label, min, max }} onChange={(value) => adjust(key, value)} />

  return <div className="pm-grid scroll-mt-24" id="stem-effects">
    <section className="pm-box pm-stack" aria-label="Обработка дорожки">
      <div className={css.head}>
        <div className={css.truncate}><small>Дорожка</small><h2 title={track.name}>{track.name}</h2></div>
        <button className="pm-btn pm-icon" type="button" aria-label="Удалить дорожку" title="Удалить дорожку" onClick={remove}>
          <Trash2 size={17} aria-hidden />
        </button>
      </div>
      <label className="pm-field">Партия и стартовые настройки
        <select value={track.role} onChange={(e) => {
          const role = e.target.value as Role
          update({ role, params: recommendStem(role, track.stats) })
        }}>
          {Object.entries(roleNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <p className="pm-note">{track.audio.numberOfChannels === 1 ? "Моно" : "Стерео"} · Пик {decibels(track.stats.peak)} дБ · RMS {decibels(track.stats.rms)} дБ
        {track.stats.peak < .0001 && " · Почти тишина"}
        {track.stats.peak >= .999 && " · Проверьте пики исходника на слух"}
      </p>
      <div>
        {band("gain", "Уровень", -48, 12)}
        {band("pan", "Панорама", -100, 100, "панорама")}
        {band("width", "Ширина", 0, 180, "%")}
        {track.audio.numberOfChannels === 1 && <p className="pm-note">Ширина доступна для стерео.</p>}
        <h3 className={css.rule}>Тембр и эффекты</h3>
        {band("low", "160 Гц")}
        {band("mid", "1,2 кГц")}
        {band("high", "6,4 кГц")}
        {band("drive", "Насыщение", 0, 100, "%")}
        {band("reverb", "Реверб", 0, 100, "%")}
      </div>
      <button type="button" className="pm-btn" onClick={() => update({ params: recommendStem(track.role, track.stats) })}>
        Подобрать настройки дорожки
      </button>
    </section>
    <section className="pm-box pm-stack" aria-label="Мастеринг">
      <div><small>Сумма дорожек</small><h2>Мастер</h2></div>
      <Spectrum playing={player.playing} live={player.live} />
      <div>
        <h3>Баланс частот</h3>
        {masterBand("low", "100 Гц")}
        {masterBand("mid", "2 кГц")}
        {masterBand("high", "8 кГц")}
        <h3 className={css.rule}>Лимитер</h3>
        {masterBand("gain", "Усиление", -18, 18)}
        {masterBand("ceiling", "Потолок", -12, -.1)}
      </div>
      <p className="pm-note">Потолок ограничивает пики WAV по отсчётам. Если звук стал плоским или слышны искажения, уменьшите усиление.</p>
      <button type="button" className="pm-btn" onClick={resetMaster}>Подобрать настройки мастера</button>
    </section>
  </div>
}
