"use client"

import { useEffect, useState, type CSSProperties, type ReactNode } from "react"
import { SmartlinkPreviewAudio } from "@/components/smartlink/smartlink-preview-audio"
import { notifySmartlinkAudioUnlocked } from "@/components/smartlink/smartlink-track-root"
import { cn } from "@/lib/utils"

type SmartlinkAudioGateProps = {
  /** Если есть src - ждём клик по оверлею, затем запускаем entrance-анимации. */
  previewAudioSrc?: string | null
  /**
   * Превью в редакторе кабинета: без полноэкранного "Послушать отрывок?",
   * только компактная кнопка звука (звук выключен по умолчанию).
   */
  preview?: boolean
  light?: boolean
  /** Цвет оболочки - синхронизируем html/body, чтобы не было чёрных полей по краям. */
  shellBackground?: string
  className?: string
  style?: CSSProperties
  children: ReactNode
}

/**
 * Пока висит "Послушать отрывок?", CSS-анимации смартлинка на паузе.
 * После клика контент перемонтируется - entrance играет с нуля, а не "уже отыграл".
 */
export function SmartlinkAudioGate({
  previewAudioSrc,
  preview = false,
  light,
  shellBackground,
  className,
  style,
  children,
}: SmartlinkAudioGateProps) {
  const hasAudio = Boolean(previewAudioSrc?.trim())
  /** Оверлей только на публичной странице, не в кабинете. */
  const needsGate = hasAudio && !preview
  const [unlocked, setUnlocked] = useState(!needsGate)
  const [animKey, setAnimKey] = useState(0)

  useEffect(() => {
    if (preview || !shellBackground) return
    const html = document.documentElement
    const body = document.body
    const prevHtml = html.style.backgroundColor
    const prevBody = body.style.backgroundColor
    html.style.backgroundColor = shellBackground
    body.style.backgroundColor = shellBackground
    return () => {
      html.style.backgroundColor = prevHtml
      body.style.backgroundColor = prevBody
    }
  }, [preview, shellBackground])

  const onUnlocked = () => {
    setUnlocked(true)
    setAnimKey((k) => k + 1)
    if (needsGate) notifySmartlinkAudioUnlocked()
  }

  return (
    <div
      className={cn(className, needsGate && !unlocked && "sl-await-intro")}
      style={style}
    >
      {hasAudio && previewAudioSrc ? (
        <SmartlinkPreviewAudio
          src={previewAudioSrc}
          light={light}
          startUnlocked={preview || !needsGate}
          onUnlocked={onUnlocked}
        />
      ) : null}
      {/*
        display:contents - absolute-слои фона позиционируются к оболочке страницы,
        а не к внутреннему врапперу (из-за него по краям просвечивал body).
      */}
      <div key={animKey} className="contents">
        {children}
      </div>
    </div>
  )
}
