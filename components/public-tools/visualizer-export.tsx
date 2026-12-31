"use client"

import { useEffect, useRef, useState } from "react"
import { Download, Film, X } from "lucide-react"
import { trackGoal } from "@/lib/analytics"
import type { JobStatus } from "@/lib/visualizer-jobs"
import type { RenderSettings } from "@/lib/public-tools/studio/types"
import styles from "./music-visualizer.module.css"

const url = "/api/visualizer/jobs"
const stages = {
  queued: "В очереди",
  preparing: "Подготовка",
  rendering: "Рендер",
  ready: "Готово",
  cancelled: "Экспорт отменён",
  error: "Ошибка",
}
const offline = "Связь с сервером прервалась. Проверьте подключение и повторите попытку."

export function ExportPanel({
  config,
  files,
  disabled,
  onReady,
}: {
  config: RenderSettings
  files: Partial<Record<"audio" | "cover" | "logo", File>>
  disabled: boolean
  onReady: (value: boolean) => void
}) {
  const [job, setJob] = useState<JobStatus>()
  const [checking, setChecking] = useState(true)
  const [error, setError] = useState("")
  const [upload, setUpload] = useState<number>()
  const active = job && ["queued", "preparing", "rendering"].includes(job.status)
  const ready = job?.status === "ready"
  const jobId = job?.id
  const expiresAt = job?.expiresAt
  const xhr = useRef<XMLHttpRequest | null>(null)
  const retry = useRef<{ key: string; settings: string; audio?: File; cover?: File; logo?: File } | null>(null)

  useEffect(() => {
    onReady(ready)
  }, [onReady, ready])
  useEffect(() => {
    const controller = new AbortController()
    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (r.ok) {
          const current = await r.json()
          if (!controller.signal.aborted) setJob(current || undefined)
        } else if (!controller.signal.aborted) setError("Не удалось восстановить историю экспорта.")
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(offline)
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false)
      })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (ready && expiresAt) {
      const t = setTimeout(
        () => {
          setJob(undefined)
          setError("Срок хранения видео истёк. Создайте новое видео.")
        },
        Math.max(0, expiresAt - Date.now())
      )
      return () => clearTimeout(t)
    }
    if (!active || !jobId) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    async function update() {
      try {
        const r = await fetch(url + "/" + jobId, { cache: "no-store" })
        const value = await r.json()
        if (disposed) return
        if (!r.ok) {
          if (r.status === 404) setJob(undefined)
          throw new Error(value.error || offline)
        }
        setError("")
        setJob(value)
      } catch (e) {
        if (!disposed) setError(e instanceof Error && !(e instanceof TypeError) ? e.message : offline)
      } finally {
        if (!disposed) timer = setTimeout(update, 1300)
      }
    }
    timer = setTimeout(update, 800)
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [active, ready, jobId, expiresAt])

  function submit() {
    if (xhr.current || disabled || active || !files.audio || checking) return
    const data = new FormData()
    const settings = JSON.stringify(config)
    const previous = retry.current
    const same =
      previous &&
      previous.settings === settings &&
      previous.audio === files.audio &&
      previous.cover === files.cover &&
      previous.logo === files.logo
    const key = same ? previous.key : crypto.randomUUID()
    retry.current = { ...files, settings, key }
    data.append("requestId", key)
    data.append("settings", settings)
    data.append("audio", files.audio)
    if (files.cover) data.append("cover", files.cover)
    if (files.logo) data.append("logo", files.logo)
    const req = (xhr.current = new XMLHttpRequest())
    setUpload(0)
    setError("")
    req.open("POST", url)
    req.responseType = "json"
    req.timeout = 15 * 60 * 1000
    req.upload.onprogress = (e) => {
      if (e.lengthComputable) setUpload(Math.round((e.loaded * 100) / e.total))
    }
    req.onload = () => {
      if (req.status === 202 || req.status === 200) {
        retry.current = null
        setJob(req.response)
      } else setError(req.response?.error || (req.status === 413 ? "Файлы превышают лимит загрузки." : offline))
    }
    req.onerror = req.ontimeout = () => setError(offline)
    req.onloadend = () => {
      xhr.current = null
      setUpload(undefined)
    }
    req.send(data)
  }

  async function cancel() {
    if (xhr.current) {
      xhr.current.abort()
      return
    }
    if (!job) return
    try {
      const r = await fetch(url + "/" + job.id, { method: "DELETE" })
      const value = await r.json()
      if (r.ok) {
        setJob(value)
        setError("")
      } else setError(value.error || offline)
    } catch {
      setError(offline)
    }
  }
  const busy = upload != null || active
  return (
    <section aria-label="Экспорт" className={styles.export}>
      <div role="status" className={styles.row}>
        <h3>Экспорт</h3>
        {upload != null ? (
          <span>Загрузка {upload}%</span>
        ) : (
          job && (
            <span className={ready ? "pm-ok" : undefined}>
              {stages[job.status]}
              {job.status === "queued" && job.position ? " · № " + job.position : ""}
              {job.status === "rendering" && " " + Math.floor(job.progress * 100) + "%"}
            </span>
          )
        )}
      </div>
      {busy ? (
        <>
          <progress
            max={1}
            value={upload != null ? upload / 100 : job?.status === "rendering" ? job.progress : undefined}
          />
          <p className="pm-note">
            {upload != null ? "Дождитесь приёма файлов." : "Вкладку можно закрыть. Вернитесь в этом браузере за видео."}
          </p>
        </>
      ) : (
        <p className="pm-note">
          {ready ? "Файл доступен в течение часа. " : ""}При экспорте трек и изображения временно передаются на сервер
          Parallax. После обработки исходники удаляются.
        </p>
      )}
      {(error || job?.error) && (
        <p className="pm-error" role="alert">
          {error || job?.error}
        </p>
      )}
      <div className={styles.exportActions}>
        {busy ? (
          <button className="pm-btn" type="button" onClick={cancel}>
            <X />
            Отменить экспорт
          </button>
        ) : (
          <>
            {ready && (
              <a
                className="pm-btn pm-primary"
                href={url + "/" + job.id + "/download"}
                download="visualizer.mp4"
                onClick={() => trackGoal("tool_free_used", { tool: "music-visualizer", variant: config.mode })}
              >
                <Download />
                Скачать MP4
              </a>
            )}
            {(!ready || files.audio) && (
              <button
                className={"pm-btn" + (ready ? "" : " pm-primary")}
                type="button"
                disabled={disabled || checking}
                onClick={submit}
              >
                <Film />
                {ready ? "Новый экспорт" : error || job?.status === "error" ? "Повторить экспорт" : "Экспорт MP4"}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  )
}
