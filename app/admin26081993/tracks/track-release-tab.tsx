import type { Dispatch, SetStateAction } from "react"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { Track } from "@/lib/tracks"
import type { UploadDraft } from "@/lib/upload-drafts"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { TabsContent } from "@/components/ui/tabs"
import { GENRES, TRACK_MOODS } from "@/lib/track-constants"
import { StreamingServicesField } from "@/components/streaming-services-field"
import { DEFAULT_RELEASE_LABEL_NAME } from "@/lib/release-label"
import type { AdminAlbum, TrackDraft } from "./track-editor-model"

const genreKeys = [...GENRES]
const moodKeys = [...TRACK_MOODS]

type TrackReleaseTabProps = {
  trackDraft: TrackDraft
  setTrackDraft: Dispatch<SetStateAction<TrackDraft | null>>
  selectedTrack: Track | null
  selectedUploadDraft: UploadDraft | null
  albums: AdminAlbum[]
}

export function TrackReleaseTab({
  trackDraft,
  setTrackDraft,
  selectedTrack,
  selectedUploadDraft,
  albums,
}: TrackReleaseTabProps) {
  const sortedAlbums = [...albums].sort((a, b) => {
    const byArtist = a.artistName.localeCompare(b.artistName)
    if (byArtist !== 0) return byArtist
    return a.title.localeCompare(b.title)
  })

  return (
    <TabsContent value="release" className="mt-0 space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
        <Label htmlFor="admin-track-name">Название трека</Label>
        <Input
          id="admin-track-name"
          value={trackDraft.trackName}
          onChange={(e) =>
            setTrackDraft((d) => d && { ...d, trackName: e.target.value })
          }
          placeholder="Название трека"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="admin-artist">Исполнитель</Label>
        <Input
          id="admin-artist"
          value={trackDraft.artistName}
          onChange={(e) =>
            setTrackDraft((d) => d && { ...d, artistName: e.target.value })
          }
          placeholder="Исполнитель"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="admin-label-name">Лейбл</Label>
        <Input
          id="admin-label-name"
          value={trackDraft.labelName}
          onChange={(e) =>
            setTrackDraft((d) => d && { ...d, labelName: e.target.value })
          }
          placeholder={DEFAULT_RELEASE_LABEL_NAME}
        />
      </div>
      <div className="space-y-2">
        <Label>Жанр</Label>
        <Select
          value={
            GENRES.includes(trackDraft.genre as (typeof GENRES)[number])
              ? trackDraft.genre
              : trackDraft.genre || "Other"
          }
          onValueChange={(v) =>
            setTrackDraft((d) => d && { ...d, genre: v })
          }
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Выберите жанр" />
          </SelectTrigger>
          <SelectContent>
            {genreKeys.map((g) => (
              <SelectItem key={g} value={g}>
                {g}
              </SelectItem>
            ))}
            {trackDraft.genre &&
              !GENRES.includes(trackDraft.genre as (typeof GENRES)[number]) && (
                <SelectItem value={trackDraft.genre}>
                  {trackDraft.genre}
                </SelectItem>
              )}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label>Настроение трека</Label>
        <Select
          value={trackDraft.mood || "__none__"}
          onValueChange={(v) =>
            setTrackDraft((d) =>
              d ? { ...d, mood: v === "__none__" ? "" : v } : d
            )
          }
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Выберите настроение" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">Не указано</SelectItem>
            {moodKeys.map((m) => (
              <SelectItem key={m} value={m}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="sm:col-span-2">
        <StreamingServicesField
          value={trackDraft.streamingScope}
          onChange={(value) =>
            setTrackDraft((d) => d && { ...d, streamingScope: value })
          }
          idPrefix="admin-track-streaming"
        />
      </div>
      {selectedTrack ? (
        <div className="space-y-2 sm:col-span-2">
          <Label>Альбом</Label>
          <Select
            value={trackDraft.albumId}
            onValueChange={(v) =>
              setTrackDraft((d) => (d ? { ...d, albumId: v } : d))
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Выберите альбом" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">Без альбома</SelectItem>
              {sortedAlbums.map((album) => (
                <SelectItem key={album.id} value={album.id}>
                  {album.artistName} - {album.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : selectedUploadDraft?.albumId ? (
        <p className="text-xs text-muted-foreground sm:col-span-2">
          Привязка к альбому (id):{" "}
          <span className="font-mono">{selectedUploadDraft.albumId}</span>
        </p>
      ) : null}
      <div className="flex flex-wrap items-start gap-3 rounded-md border border-border p-3 sm:col-span-2">
        <Checkbox
          id="admin-transfer-distributor"
          checked={trackDraft.transferFromOtherDistributor}
          onCheckedChange={(c) => {
            const on = c === true
            setTrackDraft((d) =>
              d
                ? {
                    ...d,
                    transferFromOtherDistributor: on,
                    ...(!on
                      ? { previousDistributor: "", originalReleaseDate: "" }
                      : {}),
                  }
                : d
            )
          }}
        />
        <label
          htmlFor="admin-transfer-distributor"
          className="cursor-pointer text-sm leading-snug"
        >
          Перенос от другого дистрибьютора
        </label>
      </div>
      {trackDraft.transferFromOtherDistributor ? (
        <>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="admin-previous-distributor">
              Предыдущий дистрибьютор
            </Label>
            <Input
              id="admin-previous-distributor"
              placeholder="Название дистрибьютора"
              value={trackDraft.previousDistributor}
              onChange={(e) =>
                setTrackDraft((d) =>
                  d ? { ...d, previousDistributor: e.target.value } : d
                )
              }
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="admin-original-release-date">
              Оригинальная дата релиза
            </Label>
            <Input
              id="admin-original-release-date"
              type="date"
              value={trackDraft.originalReleaseDate}
              onChange={(e) =>
                setTrackDraft((d) =>
                  d ? { ...d, originalReleaseDate: e.target.value } : d
                )
              }
            />
          </div>
        </>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="admin-catalog-number">Артикул</Label>
        <Input
          id="admin-catalog-number"
          className="font-mono"
          placeholder="PRLXM000025"
          value={trackDraft.catalogNumber}
          onChange={(e) =>
            setTrackDraft((d) => (d ? { ...d, catalogNumber: e.target.value } : d))
          }
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="admin-upc">UPC</Label>
        <Input
          id="admin-upc"
          className="font-mono"
          placeholder="UPC"
          value={trackDraft.upc}
          onChange={(e) =>
            setTrackDraft((d) => (d ? { ...d, upc: e.target.value } : d))
          }
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="admin-isrc">ISRC</Label>
        <Input
          id="admin-isrc"
          className="font-mono"
          placeholder="ISRC"
          value={trackDraft.isrc}
          onChange={(e) =>
            setTrackDraft((d) => (d ? { ...d, isrc: e.target.value } : d))
          }
        />
      </div>
      </div>
    </TabsContent>
  )
}
