"use client"

import { useEffect, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

type TrackOption = { id: string; trackName: string; artistName?: string }

export function BusinessMusicAlbumTrack({
  releaseId, value, disabled, onChange,
}: {
  releaseId: string
  value: string
  disabled: boolean
  onChange: (trackId: string) => void
}) {
  const id = useId()
  const [tracks, setTracks] = useState<TrackOption[] | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      try {
        const response = await fetch(`/api/cabinet/releases/${encodeURIComponent(releaseId)}?detail=1`, {
          signal: controller.signal, credentials: "include", cache: "no-store",
        })
        const data = response.ok ? await response.json() : null
        if (!controller.signal.aborted) setTracks(Array.isArray(data?.tracks) ? data.tracks : [])
      } catch {
        if (!controller.signal.aborted) setTracks([])
      }
    }
    void load()
    return () => controller.abort()
  }, [releaseId, attempt])
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Трек из альбома</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled || !tracks?.length}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={tracks ? "Выберите трек" : "Загрузка треков..."} />
        </SelectTrigger>
        <SelectContent>
          {tracks?.map((track, index) => (
            <SelectItem key={track.id} value={track.id}>
              {index + 1}. {track.artistName ? `${track.artistName} - ` : ""}{track.trackName}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {tracks?.length === 0 ? (
        <p role="alert" className="text-xs text-muted-foreground">
          Треки недоступны.{" "}
          <Button type="button" variant="link" className="h-auto p-0 text-xs" onClick={() => {
            setTracks(null)
            setAttempt(n => n + 1)
          }}>Загрузить ещё раз</Button>
        </p>
      ) : null}
    </div>
  )
}
