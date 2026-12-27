"use client"

import { useEffect, useRef, useState } from "react"
import { Play, RotateCcw } from "lucide-react"

type Example = { src: string; title: string }

export function ExampleVideoGallery({
  videos,
  retryLabel = "Повторить",
}: {
  videos: readonly Example[]
  retryLabel?: string
}) {
  const player = useRef<HTMLVideoElement>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    const video = player.current
    if (!video) return
    video.focus({ preventScroll: true })
    return () => {
      // Прерываем загрузку при смене ролика и закрытии окна.
      video.pause()
      video.removeAttribute("src")
      video.load()
    }
  }, [selected])

  // До выбора в разметке нет источников видео. Для больших вертикальных
  // роликов нет отдельных постеров, поэтому показываем название и кнопку.
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {videos.map(({ src, title }) => {
        const poster = src.startsWith("/videoshot/") ? src.replace(/\.mp4$/, "-poster.jpg") : undefined
        return (
          <div key={src} className="relative aspect-[9/16] overflow-hidden rounded-md border border-border bg-muted">
            {selected === src ? (
              <video
                ref={player}
                src={src}
                controls
                playsInline
                autoPlay
                poster={poster}
                className="h-full w-full object-contain bg-black"
                title={title}
                aria-label={title}
                onError={() => {
                  setFailed(src)
                  setSelected(null)
                }}
              />
            ) : (
              <button
                type="button"
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-zinc-800 to-zinc-950 text-white focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary"
                onClick={() => {
                  setFailed(null)
                  setSelected(src)
                }}
              >
                {poster ? (
                  <img src={poster} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
                ) : null}
                <span className="relative grid size-12 place-items-center rounded-full bg-black/70">
                  {failed === src ? <RotateCcw aria-hidden /> : <Play aria-hidden />}
                </span>
                <span className="relative rounded bg-black/70 px-2 py-1 text-sm">
                  {failed === src ? `${retryLabel} · ${title}` : title}
                </span>
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
