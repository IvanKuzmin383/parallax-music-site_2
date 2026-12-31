import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Download, Play } from "lucide-react"
import { fileBase } from "@/lib/public-tools/audio-editor"
import { saveSnippetHandoff } from "@/lib/public-tools/release-handoff"
import { trimAudio } from "@/lib/public-tools/trim-audio"
import { time } from "@/lib/public-tools/track-player"
import { suggestions } from "@/lib/public-tools/track-structure"
import { STORY_VIDEO_DURATION_MIN_SEC, STORY_VIDEO_DURATION_MAX_SEC } from "@/lib/story-video-theme"
import type { Recording } from "./track-analysis"
import styles from "./track-analysis.module.css"

export function SnippetPicker({ track, listen }: { track: Recording; listen: (start: number, end: number) => void }) {
  const { audio, file, report } = track
  const router = useRouter()
  const [seconds, setSeconds] = useState(audio.duration >= 15 ? 15 : 10)
  const [selected, setSelected] = useState<string>()
  const [error, setError] = useState("")
  const [sending, setSending] = useState(false)
  const picks = useMemo(() => suggestions(report.shape, audio.duration, seconds), [report, audio, seconds])
  const raw = selected ?? String(picks[0]?.start ?? 0)
  const start = Number(raw), end = start + seconds
  const valid = raw !== "" && start >= 0 && end <= audio.duration
  const canSend = seconds >= STORY_VIDEO_DURATION_MIN_SEC && seconds <= STORY_VIDEO_DURATION_MAX_SEC
  if (report.silent || audio.duration < 10) return <p className="pm-note">Для подбора нужен слышимый фрагмент от 10 секунд.</p>

  async function exportClip(send: boolean) {
    if (!valid || sending) return
    setError("")
    try {
      const wav = trimAudio(audio, { start, end, fadeIn: .01, fadeOut: .03 })
      const clip = new File([wav], fileBase(file) + "-" + start + "s.wav", { type: "audio/wav" })
      if (send) {
        setSending(true)
        await saveSnippetHandoff(clip)
        router.push("/cabinet/tools/story-video")
      } else {
        const link = document.createElement("a")
        link.download = clip.name
        link.href = URL.createObjectURL(clip)
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      }
    } catch {
      setSending(false)
      setError(send ? "Не удалось открыть редактор. Скачайте WAV и выберите его вручную." : "Не удалось собрать WAV. Проверьте границы.")
    }
  }

  return <section className="pm-stack pm-box">
    <h2>Фрагменты для сниппета</h2>
    <div className="pm-actions">{[10, 15, 30, 60].map(n => <button key={n} className="pm-btn" aria-pressed={seconds === n}
      disabled={audio.duration < n} onClick={() => { setSeconds(n); setSelected(undefined) }}>{n} с</button>)}</div>
    <p className="pm-note">Выбираем до трёх непересекающихся отрывков по энергии, контрасту и повторам. Нажмите, чтобы послушать.</p>
    <div className={styles.parts}>
      {picks.map(p => <button key={p.start} aria-pressed={start === p.start} onClick={() => {
        setSelected(String(p.start)); listen(p.start, p.start + seconds)
      }}>
        <span><Play size={13} /> {time(p.start)} - {time(p.start + seconds)}</span>
        <strong>{p.reason}</strong>
      </button>)}
    </div>
    <div className="pm-actions">
      <label className={styles.mode}>Начало, с
        <input type="number" step=".1" value={raw} min={0} max={audio.duration - seconds} onChange={e => setSelected(e.target.value)} />
      </label>
      <button className="pm-btn" disabled={!valid} onClick={() => listen(start, end)}><Play />Послушать</button>
      <button className="pm-btn pm-primary" disabled={!valid || sending} onClick={() => void exportClip(false)}><Download />Скачать WAV</button>
      {canSend && <button className="pm-btn" disabled={!valid || sending} onClick={() => void exportClip(true)}>В редактор сниппета</button>}
    </div>
    {!valid && <p className="pm-error">Начало должно быть от 0 до {Math.floor((audio.duration - seconds) * 10) / 10} с.</p>}
    <p className="pm-note">В WAV добавим плавные края 10 и 30 мс. Для редактора в кабинете выберите до {STORY_VIDEO_DURATION_MAX_SEC} секунд.</p>
    {error && <p className="pm-error" role="alert">{error}</p>}
  </section>
}
