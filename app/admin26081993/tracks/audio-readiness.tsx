"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import type { AudioReadiness } from "@/lib/release-audio-readiness"

function summary(info: AudioReadiness) {
  if (info.state === "archived") return "Оригинал в архиве"
  if (info.state !== "available") return "Не удалось подтвердить наличие оригинала"
  if (!info.released) return "Релиз ещё не вышел"
  if (!info.retainUntil) return "Нет точной даты выхода. Проверьте срок хранения вручную"
  if (!info.elapsed) {
    const until = new Date(info.retainUntil).toLocaleString("ru-RU", {
      dateStyle: "long", timeStyle: "medium", timeZone: "Europe/Moscow",
    })
    return "Хранить оригинал до " + until + " МСК"
  }
  if (info.shared) return "Файл используется другим треком. Удалять нельзя"
  if (info.missing) return "Не все отрывки готовы или читаются. Проверьте MP3 до удаления оригинала"
  return "Срок хранения истёк. Перед ручным удалением файла проверьте копию на ПК"
}

export function AudioReadinessCheck({ id }: { id: string }) {
  const [info, setInfo] = useState<AudioReadiness | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  async function check() {
    setPending(true)
    setInfo(null)
    setError(false)
    try {
      const res = await fetch(`/api/admin/tracks/${encodeURIComponent(id)}/audio-readiness`, { cache: "no-store" })
      if (!res.ok) throw new Error()
      setInfo(await res.json())
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="space-y-1 text-xs text-muted-foreground" aria-live="polite">
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void check()}>
        {pending ? "Проверяем…" : "Проверить готовность к архивированию"}
      </Button>
      {error && <p>Проверка не удалась. Не удаляйте файл</p>}
      {info && (
        <>
          <p className={info.ready ? "text-emerald-500" : "text-foreground"}>{summary(info)}</p>
          <p className="break-all">
            {info.filename && <span className="font-mono">{info.filename} · </span>}
            {info.previews + info.missing > 0
              ? `Готово MP3 ${info.previews} из ${info.previews + info.missing}`
              : "Смартлинков со звуком нет"}
          </p>
        </>
      )}
    </div>
  )
}
