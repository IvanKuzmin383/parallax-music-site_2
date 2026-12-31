import type { Dispatch, SetStateAction } from "react"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ChevronDown, ChevronUp } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { TabsContent } from "@/components/ui/tabs"
import { musicRightsRequiresAiService } from "@/lib/track-constants"
import { cn } from "@/lib/utils"
import type { TrackDraft } from "./track-editor-model"

const MUSIC_RIGHTS_OPTIONS = [
  "Музыка написана мной. Есть проект",
  "Сгенерирована в ИИ (платно)",
  "Сгенерирована в ИИ (бесплатно)",
  "Купил музыку. Есть договор/чек",
  "Скачал в интернете бесплатно",
] as const
const LYRICS_RIGHTS_OPTIONS = [
  "Являюсь автором текста",
  "Является общественным достоянием",
  "Текст сгенерирован ИИ",
  "Купил текст. Есть договор/чек",
  "Скачал в интернете бесплатно",
] as const
const PERFORMANCE_RIGHTS_OPTIONS = [
  "Являюсь исполнителем песни",
  "Исполнитель ИИ",
  "Исполнитель другой человек. Являюсь правообладалетелем",
] as const
const RIGHTS_EMPTY = "__rights_empty__"

type TrackContentTabProps = {
  trackDraft: TrackDraft
  setTrackDraft: Dispatch<SetStateAction<TrackDraft | null>>
  lyricsExpanded: boolean
  setLyricsExpanded: Dispatch<SetStateAction<boolean>>
}

export function TrackContentTab({
  trackDraft,
  setTrackDraft,
  lyricsExpanded,
  setLyricsExpanded,
}: TrackContentTabProps) {
  return (
    <TabsContent value="content" className="mt-0 space-y-4">
      <div className="grid grid-cols-1 gap-4">
        <div className="md:col-span-2 space-y-2">
        <Label htmlFor="admin-short-desc">Краткое описание трека</Label>
        <Input
          id="admin-short-desc"
          placeholder="Кратко опишите трек (до 500 символов)"
          value={trackDraft.shortDescription}
          onChange={(e) =>
            setTrackDraft((d) =>
              d ? { ...d, shortDescription: e.target.value } : d
            )
          }
        />
      </div>

      <div className="md:col-span-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="admin-lyrics">Текст песни</Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 text-muted-foreground"
            onClick={() => setLyricsExpanded((v) => !v)}
          >
            {lyricsExpanded ? (
              <>
                <ChevronUp className="h-4 w-4 mr-1" />
                Свернуть
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4 mr-1" />
                Развернуть
              </>
            )}
          </Button>
        </div>
        <Textarea
          id="admin-lyrics"
          placeholder="Вставьте полный текст песни (до 5000 символов)"
          rows={lyricsExpanded ? 16 : 3}
          value={trackDraft.lyricsText}
          onChange={(e) =>
            setTrackDraft((d) =>
              d ? { ...d, lyricsText: e.target.value } : d
            )
          }
          className={cn(
            "field-sizing-fixed resize-y",
            lyricsExpanded
              ? "min-h-64 max-h-[50vh]"
              : "min-h-[4.5rem] max-h-[4.5rem] overflow-y-auto"
          )}
        />
      </div>

      <div className="md:col-span-2 grid grid-cols-1 gap-4">
        <div className="space-y-2">
          <Label htmlFor="admin-lyrics-author">Автор слов</Label>
          <Input
            id="admin-lyrics-author"
            placeholder="Полное ФИО (без сокращений)"
            value={trackDraft.lyricsAuthor}
            onChange={(e) =>
              setTrackDraft((d) =>
                d ? { ...d, lyricsAuthor: e.target.value } : d
              )
            }
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-music-author">Автор музыки</Label>
          <Input
            id="admin-music-author"
            placeholder="Полное ФИО (без сокращений)"
            value={trackDraft.musicAuthor}
            onChange={(e) =>
              setTrackDraft((d) =>
                d ? { ...d, musicAuthor: e.target.value } : d
              )
            }
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-backing">Автор фонограммы</Label>
          <Input
            id="admin-backing"
            value={trackDraft.backingAuthor}
            onChange={(e) =>
              setTrackDraft((d) =>
                d ? { ...d, backingAuthor: e.target.value } : d
              )
            }
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-tiktok-start">Начало звука в ТикТок (сек)</Label>
          <Input
            id="admin-tiktok-start"
            type="number"
            min={0}
            max={600}
            step={1}
            value={trackDraft.tiktokSoundStartSec ?? ""}
            onChange={(e) =>
              setTrackDraft((d) =>
                d
                  ? {
                      ...d,
                      tiktokSoundStartSec:
                        e.target.value === ""
                          ? null
                          : Math.max(0, Math.trunc(Number(e.target.value)) || 0),
                    }
                  : d
              )
            }
          />
          <p className="text-xs text-muted-foreground">
            Укажите с какой секунды должен начинаться звук в ТикТок
          </p>
        </div>
        <div className="space-y-2">
          <Label>Это инструментал</Label>
          <Select
            value={trackDraft.isInstrumental ? "yes" : "no"}
            onValueChange={(value) => {
              const isInstrumental = value === "yes"
              setTrackDraft((d) =>
                d
                  ? {
                      ...d,
                      isInstrumental,
                      lyricsRights: isInstrumental ? "" : d.lyricsRights,
                      performanceRights: isInstrumental
                        ? ""
                        : d.performanceRights,
                    }
                  : d
              )
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Выберите вариант" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="no">Нет</SelectItem>
              <SelectItem value="yes">Да</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Права на музыку</Label>
          <Select
            value={
              !trackDraft.musicRights
                ? RIGHTS_EMPTY
                : MUSIC_RIGHTS_OPTIONS.includes(
                      trackDraft.musicRights as (typeof MUSIC_RIGHTS_OPTIONS)[number]
                    )
                  ? trackDraft.musicRights
                  : trackDraft.musicRights
            }
            onValueChange={(v) => {
              const rights = v === RIGHTS_EMPTY ? "" : v
              setTrackDraft((d) => {
                if (!d) return d
                const next = { ...d, musicRights: rights }
                if (!musicRightsRequiresAiService(rights)) {
                  next.musicAiService = ""
                }
                return next
              })
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={RIGHTS_EMPTY}>-</SelectItem>
              {MUSIC_RIGHTS_OPTIONS.map((opt) => (
                <SelectItem key={opt} value={opt}>
                  {opt}
                </SelectItem>
              ))}
              {trackDraft.musicRights &&
                !MUSIC_RIGHTS_OPTIONS.includes(
                  trackDraft.musicRights as (typeof MUSIC_RIGHTS_OPTIONS)[number]
                ) && (
                  <SelectItem value={trackDraft.musicRights}>
                    {trackDraft.musicRights}
                  </SelectItem>
                )}
            </SelectContent>
          </Select>
        </div>
        {musicRightsRequiresAiService(trackDraft.musicRights) && (
          <div className="space-y-2">
            <Label htmlFor="admin-ai-svc">Название/ссылка на ИИ сервис</Label>
            <Input
              id="admin-ai-svc"
              placeholder="Например: Suno, Udio, ссылка на сервис"
              value={trackDraft.musicAiService}
              onChange={(e) =>
                setTrackDraft((d) =>
                  d ? { ...d, musicAiService: e.target.value } : d
                )
              }
            />
          </div>
        )}
        {!trackDraft.isInstrumental && (
          <>
            <div className="space-y-2">
              <Label>Права на текст</Label>
              <Select
                value={
                  !trackDraft.lyricsRights
                    ? RIGHTS_EMPTY
                    : LYRICS_RIGHTS_OPTIONS.includes(
                          trackDraft.lyricsRights as (typeof LYRICS_RIGHTS_OPTIONS)[number]
                        )
                      ? trackDraft.lyricsRights
                      : trackDraft.lyricsRights
                }
                onValueChange={(v) =>
                  setTrackDraft((d) =>
                    d
                      ? {
                          ...d,
                          lyricsRights: v === RIGHTS_EMPTY ? "" : v,
                        }
                      : d
                  )
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Выберите вариант" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={RIGHTS_EMPTY}>-</SelectItem>
                  {LYRICS_RIGHTS_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                  {trackDraft.lyricsRights &&
                    !LYRICS_RIGHTS_OPTIONS.includes(
                      trackDraft.lyricsRights as (typeof LYRICS_RIGHTS_OPTIONS)[number]
                    ) && (
                      <SelectItem value={trackDraft.lyricsRights}>
                        {trackDraft.lyricsRights}
                      </SelectItem>
                    )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Права на исполнение</Label>
              <Select
                value={
                  !trackDraft.performanceRights
                    ? RIGHTS_EMPTY
                    : PERFORMANCE_RIGHTS_OPTIONS.includes(
                          trackDraft.performanceRights as (typeof PERFORMANCE_RIGHTS_OPTIONS)[number]
                        )
                      ? trackDraft.performanceRights
                      : trackDraft.performanceRights
                }
                onValueChange={(v) =>
                  setTrackDraft((d) =>
                    d
                      ? {
                          ...d,
                          performanceRights:
                            v === RIGHTS_EMPTY ? "" : v,
                        }
                      : d
                  )
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Выберите вариант" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={RIGHTS_EMPTY}>-</SelectItem>
                  {PERFORMANCE_RIGHTS_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                  {trackDraft.performanceRights &&
                    !PERFORMANCE_RIGHTS_OPTIONS.includes(
                      trackDraft.performanceRights as (typeof PERFORMANCE_RIGHTS_OPTIONS)[number]
                    ) && (
                      <SelectItem value={trackDraft.performanceRights}>
                        {trackDraft.performanceRights}
                      </SelectItem>
                    )}
                </SelectContent>
              </Select>
            </div>
          </>
        )}
      </div>


      </div>
    </TabsContent>
  )
}
