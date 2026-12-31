"use client"

import {
  Children,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { format } from "date-fns"
import { ru } from "date-fns/locale"
import { Info, Pause, Play } from "lucide-react"
import { openCabinetSupportChat } from "@/components/cabinet/support/cabinet-support-chat"
import type { ReleaseAudioState } from "@/lib/cabinet/release-audio"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { Release } from "@/lib/releases"
import type { Track } from "@/lib/tracks"
import { COVER_AI_LEVEL_LABELS, type CoverAiLevel } from "@/lib/cover-ai-level"
import { streamingScopeShortLabel } from "@/components/streaming-services-field"
import {
  AI_LABELING_COMPOSITION_FIELDS,
  AI_LABELING_DETAIL_BINARY_LABELS,
  AI_LABELING_DETAIL_TERNARY_LABELS,
  AI_LABELING_RECORDING_FIELDS,
  aiLabelingModeLabel,
  type AiBinaryChoice,
  type AiTernaryChoice,
} from "@/lib/track-ai-labeling"
import { cn } from "@/lib/utils"

function formatAudioClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00"
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, "0")}`
}

function readAudioDuration(audio: HTMLAudioElement): number {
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

function formatMetaDate(raw?: string | null): string | null {
  if (!raw?.trim()) return null
  try {
    const d = new Date(raw.includes("T") ? raw : `${raw}T12:00:00`)
    if (Number.isNaN(d.getTime())) return raw
    return format(d, "d MMMM yyyy", { locale: ru })
  } catch {
    return raw
  }
}

function MetaSection({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  const items = Children.toArray(children).filter(Boolean)
  if (items.length === 0) return null
  return (
    <section className="rounded-xl bg-muted/15 px-3.5 py-3">
      <h3 className="mb-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      <dl className="space-y-2.5">{items}</dl>
    </section>
  )
}

function MetaRow({
  label,
  value,
}: {
  label: string
  value?: string | number | null | boolean
}) {
  if (value === undefined || value === null || value === "") return null
  const display =
    typeof value === "boolean" ? (value ? "Да" : "Нет") : String(value)
  return (
    <div className="grid grid-cols-1 gap-0.5 sm:grid-cols-[8.5rem_1fr] sm:gap-x-4 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words font-medium text-foreground whitespace-pre-wrap">
        {display}
      </dd>
    </div>
  )
}

function MetaTextBlock({
  label,
  value,
}: {
  label: string
  value?: string | null
}) {
  if (!value?.trim()) return null
  return (
    <div className="space-y-1.5 text-sm">
      <p className="text-muted-foreground">{label}</p>
      <div className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted/20 px-3 py-2.5 leading-relaxed text-foreground">
        {value}
      </div>
    </div>
  )
}

function TrackMetaList({
  track,
  /** Не дублировать поля, уже показанные в карточке релиза. */
  omitReleaseOverlap = false,
}: {
  track: Track
  omitReleaseOverlap?: boolean
}) {
  const ai = track.aiLabeling
  const explicit =
    track.hasExplicitLanguage === null
      ? null
      : track.hasExplicitLanguage
        ? "Да"
        : "Нет"

  const aiDetailRows =
    ai?.mode === "partial" && ai.details
      ? [
          ...AI_LABELING_COMPOSITION_FIELDS.map((f) => (
            <MetaRow
              key={f.key}
              label={f.label}
              value={
                ai.details?.[f.key]
                  ? AI_LABELING_DETAIL_BINARY_LABELS[ai.details[f.key] as AiBinaryChoice]
                  : null
              }
            />
          )),
          ...AI_LABELING_RECORDING_FIELDS.map((f) => (
            <MetaRow
              key={f.key}
              label={f.label}
              value={
                ai.details?.[f.key]
                  ? AI_LABELING_DETAIL_TERNARY_LABELS[ai.details[f.key] as AiTernaryChoice]
                  : null
              }
            />
          )),
        ]
      : []

  return (
    <div className="space-y-3">
      <MetaSection title="О треке">
        {!omitReleaseOverlap ? (
          <>
            <MetaRow label="Название" value={track.trackName} />
            <MetaRow label="Артист" value={track.artistName} />
            <MetaRow label="Лейбл" value={track.labelName} />
            <MetaRow
              label="Площадки"
              value={streamingScopeShortLabel(track.streamingScope)}
            />
          </>
        ) : null}
        <MetaRow label="Версия" value={track.trackVersion || null} />
        {!omitReleaseOverlap ? <MetaRow label="Жанр" value={track.genre} /> : null}
        <MetaRow label="Настроение" value={track.mood || null} />
        <MetaRow label="Инструментал" value={track.isInstrumental} />
        {!track.isInstrumental ? (
          <>
            <MetaRow label="Ненормативная лексика" value={explicit} />
            <MetaRow label="Язык текста" value={track.lyricsLanguage || null} />
          </>
        ) : null}
        <MetaRow
          label="Начало в TikTok"
          value={
            track.tiktokSoundStartSec != null
              ? `${track.tiktokSoundStartSec} сек.`
              : null
          }
        />
      </MetaSection>

      {!track.isInstrumental || track.shortDescription ? (
        <MetaSection title="Текст и описание">
          <MetaTextBlock label="Описание" value={track.shortDescription || null} />
          {!track.isInstrumental ? (
            <MetaTextBlock label="Текст песни" value={track.lyricsText || null} />
          ) : null}
        </MetaSection>
      ) : null}

      <MetaSection title="Авторы и права">
        {!track.isInstrumental ? (
          <>
            <MetaRow label="Автор слов" value={track.lyricsAuthor || null} />
            <MetaRow label="Права на текст" value={track.lyricsRights || null} />
          </>
        ) : null}
        <MetaRow label="Автор музыки" value={track.musicAuthor || null} />
        <MetaRow label="Права на музыку" value={track.musicRights || null} />
        <MetaRow label="ИИ-сервис (музыка)" value={track.musicAiService || null} />
        <MetaRow label="Права на исполнение" value={track.performanceRights || null} />
        <MetaRow label="Автор минуса / бэка" value={track.backingAuthor || null} />
      </MetaSection>

      <MetaSection title="Коды и перенос">
        {!omitReleaseOverlap ? <MetaRow label="UPC" value={track.upc || null} /> : null}
        {!omitReleaseOverlap ? <MetaRow label="ISRC" value={track.isrc || null} /> : null}
        <MetaRow
          label="Перенос с другого дистрибьютора"
          value={track.transferFromOtherDistributor ? "Да" : null}
        />
        <MetaRow label="Предыдущий дистрибьютор" value={track.previousDistributor || null} />
        <MetaRow
          label="Оригинальная дата релиза"
          value={formatMetaDate(track.originalReleaseDate)}
        />
      </MetaSection>

      <MetaSection title="AI-маркировка">
        <MetaRow
          label="Режим"
          value={ai?.mode ? aiLabelingModeLabel(ai.mode) : null}
        />
        {aiDetailRows}
      </MetaSection>
    </div>
  )
}

function ReleaseMetaList({
  release,
  tracks,
}: {
  release: Release | null
  tracks: Track[]
}) {
  const first = tracks[0]
  const coverAi = release?.coverCreatedWithAi as CoverAiLevel | null | undefined

  return (
    <MetaSection title="Релиз">
      <MetaRow label="Лейбл" value={release?.labelName ?? first?.labelName} />
      <MetaRow
        label="Обложка (ИИ)"
        value={coverAi ? COVER_AI_LEVEL_LABELS[coverAi] : null}
      />
      <MetaRow label="Заказана AI-обложка" value={release?.requestAiCover ? "Да" : null} />
    </MetaSection>
  )
}

export function ReleaseTrackListPlayer({
  releaseId,
  tracks,
  isAlbum,
  availability,
}: {
  /** Если есть сущность релиза - используем её audio URL. */
  releaseId?: string | null
  tracks: Track[]
  isAlbum: boolean
  availability?: Record<string, ReleaseAudioState>
}) {
  const [failure, setFailure] = useState<{ id: string; snapshot: typeof availability } | null>(null)
  const failedId = failure && failure.snapshot === availability ? failure.id : null
  const [openedAt] = useState(Date.now)
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [audioTime, setAudioTime] = useState(0)
  const [audioDuration, setAudioDuration] = useState(0)
  const [trackDurations, setTrackDurations] = useState<Record<string, number>>({})
  const [infoTrack, setInfoTrack] = useState<Track | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const seekingRef = useRef(false)

  const audioSrcFor = useCallback(
    (trackId: string) =>
      releaseId
        ? `/api/cabinet/releases/${releaseId}/audio/${trackId}`
        : `/api/cabinet/tracks/${trackId}/audio`,
    [releaseId],
  )

  const rememberDuration = useCallback((trackId: string, seconds: number) => {
    if (!(seconds > 0)) return
    setTrackDurations((prev) =>
      prev[trackId] != null && Math.abs(prev[trackId] - seconds) < 0.05
        ? prev
        : { ...prev, [trackId]: seconds },
    )
  }, [])

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.onerror = null
      audioRef.current.pause()
      audioRef.current.src = ""
      audioRef.current = null
    }
    setPlayingTrackId(null)
    setIsPlaying(false)
    setAudioTime(0)
    setAudioDuration(0)
  }, [])

  useEffect(() => () => stopAudio(), [stopAudio])

  const togglePlay = (trackId: string) => {
    if (playingTrackId === trackId && audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause()
        setIsPlaying(false)
      } else {
        void audioRef.current.play().catch(() => undefined)
      }
      return
    }

    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.src = ""
    }

    setFailure(null)
    const audio = new Audio(audioSrcFor(trackId))
    audio.preload = "auto"
    audioRef.current = audio
    seekingRef.current = false
    setPlayingTrackId(trackId)
    setAudioTime(0)
    setAudioDuration(0)

    const sync = () => {
      const next = readAudioDuration(audio)
      if (next > 0) {
        setAudioDuration(next)
        rememberDuration(trackId, next)
      }
    }

    audio.ontimeupdate = () => {
      if (!seekingRef.current) setAudioTime(audio.currentTime)
      sync()
    }
    audio.onloadedmetadata = sync
    audio.ondurationchange = sync
    audio.onloadeddata = sync
    audio.oncanplay = sync
    audio.onended = () => {
      setIsPlaying(false)
      setAudioTime(0)
    }
    audio.onplay = () => setIsPlaying(true)
    audio.onpause = () => setIsPlaying(false)

    const fail = () => {
      if (audioRef.current !== audio) return
      stopAudio()
      setFailure({ id: trackId, snapshot: availability })
    }
    audio.onerror = fail
    void audio.play().catch(fail)
  }

  const seekTo = (nextTime: number) => {
    const audio = audioRef.current
    if (!audio || !Number.isFinite(nextTime)) return
    const duration = readAudioDuration(audio)
    const capped = duration > 0 ? Math.min(Math.max(0, nextTime), duration) : Math.max(0, nextTime)
    try {
      audio.currentTime = capped
      setAudioTime(capped)
    } catch {
      // ignore
    }
  }

  const ordered = useMemo(
    () => [...tracks].sort((a, b) => (a.trackOrder ?? 0) - (b.trackOrder ?? 0)),
    [tracks],
  )

  useEffect(() => {
    const loaders: HTMLAudioElement[] = []
    for (const track of ordered) {
      if (availability && availability[track.id]?.state !== "available") continue
      const audio = new Audio()
      audio.preload = "metadata"
      const apply = () => rememberDuration(track.id, readAudioDuration(audio))
      audio.addEventListener("loadedmetadata", apply)
      audio.addEventListener("durationchange", apply)
      audio.src = audioSrcFor(track.id)
      loaders.push(audio)
    }
    return () => {
      for (const audio of loaders) {
        audio.removeAttribute("src")
        audio.load()
      }
    }
  }, [ordered, availability, audioSrcFor, rememberDuration])

  if (ordered.length === 0) return null
  const states = ordered.map(track => availability?.[track.id])
  const archived = states.filter(item => item?.state === "archived").length
  const unavailable = failedId || states.some(item => item?.state === "unavailable")
  const until = states.find(item => item?.retainUntil)?.retainUntil

  return (
    <>
      <ol className="divide-y divide-border/40 overflow-hidden rounded-xl bg-muted/15">
        {ordered.map((track, i) => {
          const active = playingTrackId === track.id
          const state = states[i]?.state
          const disabled = Boolean(availability && state !== "available")
          const title = track.trackName.trim() || "Без названия"
          const version = track.trackVersion?.trim()
          const duration = (active ? audioDuration : 0) || trackDurations[track.id] || 0
          const seekMax = Math.max(duration, audioTime, 0.1)
          return (
            <li key={track.id} className="px-3 py-3 sm:px-4">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 shrink-0 text-muted-foreground tabular-nums text-sm">
                  {i + 1}
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="shrink-0 h-8 w-8"
                  disabled={disabled}
                  onClick={() => togglePlay(track.id)}
                  aria-label={disabled ? "Прослушивание недоступно" : active && isPlaying ? "Пауза" : "Слушать"}
                >
                  {active && isPlaying ? (
                    <Pause className="h-4 w-4" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                </Button>
                <div className={cn("min-w-0", active ? "max-w-[35%] shrink" : "flex-1")}>
                  <p className="text-sm font-medium truncate">
                    {title}
                    {version ? (
                      <span className="text-muted-foreground font-normal"> · {version}</span>
                    ) : null}
                  </p>
                  {state === "archived" && archived < ordered.length ? (
                    <span className="text-xs text-muted-foreground">В архиве</span>
                  ) : state === "unavailable" || failedId === track.id ? (
                    <span className="text-xs text-muted-foreground">Аудиофайл временно недоступен</span>
                  ) : null}
                </div>
                {active ? (
                  <div className="flex min-w-0 flex-1 items-center gap-2 sm:ml-2">
                    <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                      {formatAudioClock(audioTime)}
                    </span>
                    <Slider
                      className="min-w-0 flex-1"
                      min={0}
                      max={seekMax}
                      step={0.1}
                      value={[Math.min(audioTime, seekMax)]}
                      onValueChange={(v) => {
                        seekingRef.current = true
                        setAudioTime(v[0] ?? 0)
                      }}
                      onValueCommit={(v) => {
                        seekingRef.current = false
                        seekTo(v[0] ?? 0)
                      }}
                    />
                  </div>
                ) : null}
                {!disabled && duration > 0 ? (
                  <span className="min-w-[4ch] shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                    {formatAudioClock(duration)}
                  </span>
                ) : null}
                {isAlbum ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0 gap-1.5"
                    onClick={() => setInfoTrack(track)}
                  >
                    <Info className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">О треке</span>
                  </Button>
                ) : null}
              </div>
            </li>
          )
        })}
      </ol>
      {until && Date.parse(until) > openedAt ? (
        <p className="mt-2 text-xs text-muted-foreground">
          После выхода релиза аудио доступно в кабинете минимум 7 дней, до{" "}
          {new Date(until).toLocaleString("ru-RU", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Moscow" })} МСК
        </p>
      ) : null}
      {archived > 0 || unavailable ? (
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground" role="status">
          {archived > 0
            ? (archived === 1 ? "Аудиофайл перенесён в архив. " : "Аудиофайлы перенесены в архив. ") +
              "Чтобы послушать запись, обратитесь к администратору. "
            : "Если запись не воспроизводится, обратитесь к администратору. "}
          <button type="button" className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
            onClick={() => openCabinetSupportChat()}>Написать в поддержку</button>
        </p>
      ) : null}

      <Dialog open={Boolean(infoTrack)} onOpenChange={(open) => !open && setInfoTrack(null)}>
        <DialogContent className="cabinet-scroll max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {infoTrack?.trackName.trim() || "Информация о треке"}
            </DialogTitle>
            {infoTrack?.artistName ? (
              <DialogDescription>{infoTrack.artistName}</DialogDescription>
            ) : null}
          </DialogHeader>
          {infoTrack ? <TrackMetaList track={infoTrack} /> : null}
        </DialogContent>
      </Dialog>
    </>
  )
}

export function ReleaseInformation({
  release,
  tracks,
  isAlbum,
}: {
  release: Release | null
  tracks: Track[]
  isAlbum: boolean
}) {
  return (
    <div className="space-y-3">
      <ReleaseMetaList release={release} tracks={tracks} />
      {!isAlbum && tracks[0] ? <TrackMetaList track={tracks[0]} omitReleaseOverlap /> : null}
    </div>
  )
}

export function ModerationNoteAside({
  note,
  maxHeight,
  className,
}: {
  note: string
  /** Не выше блока обложки; длинный текст - скролл и "Показать полностью" в модалке. */
  maxHeight?: number | null
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const bodyRef = useRef<HTMLParagraphElement>(null)
  const [overflows, setOverflows] = useState(false)

  const LINE_EXTRA_PX = 46 // ≈ 2 строки text-sm leading-relaxed
  const cap = maxHeight && maxHeight > 0 ? maxHeight + LINE_EXTRA_PX : undefined

  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const check = () => {
      setOverflows(el.scrollHeight > el.clientHeight + 2)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [note, cap])

  const showToggle = Boolean(cap) && overflows

  return (
    <>
      <aside
        className={cn(
          "flex w-full shrink-0 flex-col rounded-lg px-4 py-3",
          "bg-[#D48C48]/15",
          "shadow-[0_0_24px_-8px_rgba(212,140,72,0.45)]",
          className,
        )}
        style={cap ? { maxHeight: cap } : undefined}
      >
        <p className="shrink-0 text-xs font-semibold uppercase tracking-wide text-[#E8B86D]">
          Комментарий модерации
        </p>
        <p
          ref={bodyRef}
          className={cn(
            "mt-1.5 min-h-0 flex-1 text-sm leading-relaxed whitespace-pre-wrap text-[#F8E6C8]",
            cap && "cabinet-sidebar-scroll overflow-y-auto",
          )}
        >
          {note}
        </p>
        {showToggle ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-2 shrink-0 self-start text-xs font-medium text-[#E8B86D] underline-offset-2 hover:underline"
          >
            Показать полностью
          </button>
        ) : null}
      </aside>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Комментарий модерации</DialogTitle>
          </DialogHeader>
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">{note}</p>
        </DialogContent>
      </Dialog>
    </>
  )
}
