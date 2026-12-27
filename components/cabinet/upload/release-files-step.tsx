import { useRef, useState } from "react"
import { MAX_RELEASE_WAV_MIB } from "@/lib/cabinet-wav-upload-limits"
import { ArrowDown, ArrowUp, GripVertical, Pause, Play, Trash2, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Progress } from "@/components/ui/progress"
import { Slider } from "@/components/ui/slider"
import { cn } from "@/lib/utils"
import type { ReleaseKind } from "@/lib/releases"
import type { Track } from "@/lib/tracks"
import { wizardFieldId } from "@/lib/cabinet-wizard-field-focus"
import { useReleaseAudioPreview, formatAudioClock } from "./use-release-audio-preview"

export type AudioUploadItem = {
  id: string
  fileName: string
  progress: number
  status: "pending" | "uploading" | "done" | "error"
  error?: string
}

type ReleaseFilesStepProps = {
  releaseId?: string
  kind: ReleaseKind
  tracks: Track[]
  uploadQueue: AudioUploadItem[]
  isUploadingAudio: boolean
  formDisabled: boolean
  handleAudioFiles: (files: FileList) => Promise<void>
  onDelete: (trackId: string) => Promise<void>
  persistTrackOrder: (tracks: Track[]) => Promise<void>
}

export function ReleaseFilesStep({
  releaseId,
  kind,
  tracks,
  uploadQueue,
  isUploadingAudio,
  formDisabled,
  handleAudioFiles,
  onDelete,
  persistTrackOrder,
}: ReleaseFilesStepProps) {
  const [dragTrackIndex, setDragTrackIndex] = useState<number | null>(null)
  const [dragOverTrackIndex, setDragOverTrackIndex] = useState<number | null>(null)
  const audioInputRef = useRef<HTMLInputElement>(null)
  const {
    playingTrackId, isAudioPlaying, audioTime, audioDuration, togglePlay, stopAudio, previewSeek, commitSeek,
  } = useReleaseAudioPreview(releaseId)

  const deleteTrack = (trackId: string) => {
    if (playingTrackId === trackId) stopAudio()
    return onDelete(trackId)
  }

  const reorderTracksByIndex = async (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= tracks.length || to >= tracks.length) return
    const next = [...tracks]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    await persistTrackOrder(next)
  }

  const moveTrack = async (index: number, direction: -1 | 1) => {
    await reorderTracksByIndex(index, index + direction)
  }

  return (
    <div className="space-y-4" data-wizard-field={wizardFieldId("release-tracks")}>
      <p className="text-sm text-muted-foreground">
        Формат файла: *.wav · Частота дискретизации: 44 100 Гц · Стерео · меньше {MAX_RELEASE_WAV_MIB} МиБ
        {kind === "album" ? " · можно выбрать или перетащить несколько файлов" : ""}
      </p>
      <div
        className={cn(
          "border border-dashed border-border rounded-lg p-8 text-center transition-colors",
          formDisabled ? "opacity-50 pointer-events-none" : "cursor-pointer hover:bg-muted/30",
          isUploadingAudio && "border-primary/50 bg-primary/5"
        )}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          if (formDisabled) return
          void handleAudioFiles(e.dataTransfer.files)
        }}
        onClick={() => !formDisabled && audioInputRef.current?.click()}
      >
        {isUploadingAudio ? (
          <Spinner className="h-10 w-10 mx-auto text-primary mb-2" />
        ) : (
          <Upload className="h-10 w-10 mx-auto text-muted-foreground mb-2" />
        )}
        <p className="text-sm">
          {isUploadingAudio
            ? "Идёт загрузка - не закрывайте страницу"
            : "Перетащите WAV сюда или нажмите для выбора"}
        </p>
      </div>
      <input
        ref={audioInputRef}
        type="file"
        accept=".wav,audio/wav"
        multiple={kind === "album"}
        className="hidden"
        disabled={formDisabled}
        onChange={(e) => {
          if (e.target.files?.length) void handleAudioFiles(e.target.files)
          e.target.value = ""
        }}
      />
      {uploadQueue.some((item) => item.status !== "done") ? (
        <ul className="space-y-2">
          {uploadQueue
            .filter((item) => item.status !== "done")
            .map((item) => (
            <li key={item.id} className="rounded-md border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{item.fileName}</span>
                <span className="text-muted-foreground shrink-0">
                  {item.status === "pending" && "В очереди"}
                  {item.status === "uploading" && `${item.progress}%`}
                  {item.status === "error" && "Ошибка"}
                </span>
              </div>
              {item.status === "uploading" ? <Progress value={item.progress} /> : null}
              {item.error ? <p className="text-xs text-destructive">{item.error}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <ul className="space-y-2">
        {tracks.map((track, index) => {
          const isActive = playingTrackId === track.id
          const canReorder = kind === "album" && tracks.length > 1 && !formDisabled
          const trackTitle = track.trackName.trim() || `Трек ${index + 1}`
          return (
          <li
            key={track.id}
            className={cn(
              "flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-border p-3 transition-colors sm:flex-nowrap",
              dragTrackIndex === index && "opacity-50",
              dragOverTrackIndex === index && dragTrackIndex !== index && "border-primary bg-primary/5",
            )}
            onDragOver={(e) => {
              if (!canReorder || dragTrackIndex === null) return
              e.preventDefault()
              e.dataTransfer.dropEffect = "move"
              if (dragOverTrackIndex !== index) setDragOverTrackIndex(index)
            }}
            onDrop={(e) => {
              if (!canReorder || dragTrackIndex === null) return
              e.preventDefault()
              e.stopPropagation()
              const from = dragTrackIndex
              setDragTrackIndex(null)
              setDragOverTrackIndex(null)
              void reorderTracksByIndex(from, index)
            }}
            onDragEnd={() => {
              setDragTrackIndex(null)
              setDragOverTrackIndex(null)
            }}
          >
            {canReorder ? (
              <div
                className="cursor-grab touch-none text-muted-foreground active:cursor-grabbing"
                draggable
                aria-hidden="true"
                title={`Перетащить трек ${index + 1}`}
                onDragStart={(e) => {
                  setDragTrackIndex(index)
                  e.dataTransfer.effectAllowed = "move"
                  e.dataTransfer.setData("text/plain", track.id)
                }}
              >
                <GripVertical className="h-4 w-4" />
              </div>
            ) : null}
            <span className="text-sm text-muted-foreground w-6 shrink-0">{index + 1}</span>
            <span className={cn(
              "min-w-0 flex-1 text-sm [overflow-wrap:anywhere] sm:max-w-[40%] md:max-w-[12rem]",
              kind === "album" && "max-sm:basis-[calc(100%-4rem)]",
            )}>
              {trackTitle}
            </span>
            {isActive ? (
              <div className="order-last flex w-full min-w-0 items-center gap-2 sm:order-none sm:w-auto sm:flex-[1.5]">
                <span className="w-10 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                  {formatAudioClock(audioTime)}
                </span>
                <Slider
                  className="min-w-0 flex-1"
                  min={0}
                  max={Math.max(audioDuration, audioTime, 0.1)}
                  step={0.1}
                  value={[Math.min(audioTime, Math.max(audioDuration, audioTime, 0.1))]}
                  disabled={!isActive}
                  aria-label="Перемотка трека"
                  onValueChange={(vals) => previewSeek(vals[0] ?? 0)}
                  onValueCommit={(vals) => commitSeek(vals[0] ?? 0)}
                  onPointerDown={(e) => e.stopPropagation()}
                />
                <span className="w-10 shrink-0 text-[11px] tabular-nums text-muted-foreground">
                  {formatAudioClock(audioDuration)}
                </span>
              </div>
            ) : (
              <div className="hidden min-w-0 flex-[1.5] sm:block" />
            )}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`${isActive && isAudioPlaying ? "Приостановить" : "Воспроизвести"} «${trackTitle}»`}
              disabled={formDisabled}
              onClick={() => togglePlay(track.id)}
            >
              {isActive && isAudioPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </Button>
            {kind === "album" ? (
              <>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Переместить трек ${index + 1} вверх`}
                  disabled={index === 0 || formDisabled}
                  onClick={() => void moveTrack(index, -1)}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Переместить трек ${index + 1} вниз`}
                  disabled={index === tracks.length - 1 || formDisabled}
                  onClick={() => void moveTrack(index, 1)}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
              </>
            ) : null}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={formDisabled}
              aria-label="Удалить аудиофайл"
              title="Удалить"
              onClick={() => void deleteTrack(track.id)}
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </li>
          )
        })}
      </ul>
    </div>
  )
}
