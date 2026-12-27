"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

export const formatAudioClock = (sec: number) => {
  if (!Number.isFinite(sec) || sec < 0) return "0:00"
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, "0")}`
}

const readAudioDuration = (audio: HTMLAudioElement): number => {
  if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration
  try {
    if (audio.seekable.length > 0) {
      const end = audio.seekable.end(audio.seekable.length - 1)
      if (Number.isFinite(end) && end > 0) return end
    }
  } catch {
    // ignore
  }
  return 0
}

export function useReleaseAudioPreview(releaseId?: string) {
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null)
  const [isAudioPlaying, setIsAudioPlaying] = useState(false)
  const [audioTime, setAudioTime] = useState(0)
  const [audioDuration, setAudioDuration] = useState(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioSeekingRef = useRef(false)

  const syncAudioDuration = (audio: HTMLAudioElement) => {
    const next = readAudioDuration(audio)
    if (next > 0) setAudioDuration(next)
  }

  const detachAudio = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    audioRef.current = null
    audio.ontimeupdate = audio.onloadedmetadata = audio.ondurationchange = null
    audio.onloadeddata = audio.oncanplay = audio.onended = null
    audio.onplay = audio.onpause = null
    audio.pause()
    audio.removeAttribute("src")
    audio.load()
  }, [])

  const stopAudio = useCallback(() => {
    detachAudio()
    audioSeekingRef.current = false
    setPlayingTrackId(null)
    setIsAudioPlaying(false)
    setAudioTime(0)
    setAudioDuration(0)
  }, [detachAudio])

  const play = (audio: HTMLAudioElement) => {
    void audio.play().catch((err) => {
      if (audioRef.current !== audio || err?.name === "AbortError") return
      toast.error("Не удалось воспроизвести")
      stopAudio()
    })
  }

  const togglePlay = (trackId: string) => {
    if (!releaseId) return

    if (playingTrackId === trackId && audioRef.current) {
      if (isAudioPlaying) {
        audioRef.current.pause()
        setIsAudioPlaying(false)
      } else {
        play(audioRef.current)
      }
      return
    }

    detachAudio()
    const audio = new Audio()
    audio.preload = "metadata"
    audioRef.current = audio
    audioSeekingRef.current = false
    setPlayingTrackId(trackId)
    setIsAudioPlaying(false)
    setAudioTime(0)
    setAudioDuration(0)

    audio.ontimeupdate = () => {
      if (!audioSeekingRef.current) setAudioTime(audio.currentTime)
      syncAudioDuration(audio)
    }
    audio.onloadedmetadata = () => syncAudioDuration(audio)
    audio.ondurationchange = () => syncAudioDuration(audio)
    audio.onloadeddata = () => syncAudioDuration(audio)
    audio.oncanplay = () => syncAudioDuration(audio)
    audio.onended = () => {
      setIsAudioPlaying(false)
      setAudioTime(0)
    }
    audio.onplay = () => setIsAudioPlaying(true)
    audio.onpause = () => setIsAudioPlaying(false)
    audio.src = `/api/cabinet/releases/${releaseId}/audio/${trackId}`
    play(audio)
  }

  const seekAudio = (nextTime: number) => {
    const audio = audioRef.current
    if (!audio || !Number.isFinite(nextTime)) return
    const duration = readAudioDuration(audio)
    const capped =
      duration > 0
        ? Math.min(Math.max(0, nextTime), duration)
        : Math.max(0, nextTime)
    try {
      audio.currentTime = capped
      setAudioTime(capped)
    } catch {
      toast.error("Перемотка пока недоступна")
    }
  }

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) stopAudio()
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [stopAudio])

  useEffect(() => detachAudio, [detachAudio])

  const previewSeek = (value: number) => {
    audioSeekingRef.current = true
    setAudioTime(value)
  }

  const commitSeek = (value: number) => {
    seekAudio(value)
    audioSeekingRef.current = false
  }

  return { playingTrackId, isAudioPlaying, audioTime, audioDuration, togglePlay, stopAudio, previewSeek, commitSeek }
}
