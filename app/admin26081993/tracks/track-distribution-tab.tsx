import type { Dispatch, SetStateAction } from "react"
import { Button } from "@/components/ui/button"
import { format } from "date-fns"
import { ru } from "date-fns/locale"
import { Copy, Users, Loader2, Wand2 } from "lucide-react"
import type { Track } from "@/lib/tracks"
import type { UploadDraft } from "@/lib/upload-drafts"
import { SMARTLINK_PLATFORMS, type PlatformLinks } from "@/lib/smartlink-platforms"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { TabsContent } from "@/components/ui/tabs"
import { AI_COVER_REQUEST_PRICE_RUB } from "@/lib/track-constants"
import { uploadDraftMediaEditable, type TrackDraft } from "./track-editor-model"
import type { useTrackMediaUploads } from "./use-track-media-uploads"

type TrackDistributionTabProps = {
  trackDraft: TrackDraft
  setTrackDraft: Dispatch<SetStateAction<TrackDraft | null>>
  selectedTrack: Track | null
  selectedUploadDraft: UploadDraft | null
  media: ReturnType<typeof useTrackMediaUploads>
  resolvingTrackLinks: boolean
  handleResolveTrackPlatformLinks: () => Promise<void>
  handleOpenCabinetUser: (userId: string) => Promise<void>
  handleCopySmartlink: (slug: string) => void
  getSmartlinkUrl: (slug: string) => string
}

export function TrackDistributionTab({
  trackDraft,
  setTrackDraft,
  selectedTrack,
  selectedUploadDraft,
  media,
  resolvingTrackLinks,
  handleResolveTrackPlatformLinks,
  handleOpenCabinetUser,
  handleCopySmartlink,
  getSmartlinkUrl,
}: TrackDistributionTabProps) {
  const {
    coverRefreshKey,
    uploadingCoverId,
    uploadingDraftCoverId,
    uploadingDraftAudioId,
    coverFileInputKey,
    draftCoverFileInputKey,
    draftAudioFileInputKey,
    handleCoverFileChange,
    handleUploadDraftCoverFileChange,
    handleUploadDraftAudioFileChange,
  } = media

  return (
    <TabsContent value="distribution" className="mt-0 space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="md:col-span-2 space-y-2">
        <Label>
          Обложка
          {selectedTrack || selectedUploadDraft ? " (заменить файл)" : ""}
        </Label>
        {selectedTrack ? (
          selectedTrack.needsAiCover && !selectedTrack.coverPath?.trim() ? (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              Пользователь заказал ИИ-обложку ({AI_COVER_REQUEST_PRICE_RUB} руб.) - файла ещё нет.
            </p>
          ) : null
        ) : selectedUploadDraft?.payload.requestAiCover && !selectedUploadDraft.coverRelPath ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Заказ ИИ-обложки ({AI_COVER_REQUEST_PRICE_RUB} руб.) - файла в черновике ещё нет.
          </p>
        ) : null}
        <div className="rounded-lg border overflow-hidden max-w-xs min-h-[120px] bg-muted">
          {selectedTrack ? (
            selectedTrack.coverPath?.trim() ? (
              <img
                src={`/api/admin/uploads/cover/${selectedTrack.id}?t=${coverRefreshKey[selectedTrack.id] || Date.now()}`}
                alt=""
                className="w-full h-auto"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = "none"
                }}
                key={`${selectedTrack.id}-${coverRefreshKey[selectedTrack.id] || selectedTrack.coverPath}`}
              />
            ) : (
              <div className="p-4 text-sm text-muted-foreground text-center">
                Превью недоступно до загрузки обложки.
              </div>
            )
          ) : selectedUploadDraft?.coverRelPath ? (
            <img
              src={`/api/admin/upload-drafts/${encodeURIComponent(selectedUploadDraft.id)}/cover?t=${coverRefreshKey[selectedUploadDraft.id] || 0}`}
              alt=""
              className="w-full h-auto"
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = "none"
              }}
              key={`draft-${selectedUploadDraft.id}-${coverRefreshKey[selectedUploadDraft.id] || selectedUploadDraft.coverRelPath}`}
            />
          ) : (
            <div className="p-4 text-sm text-muted-foreground text-center">
              Файла обложки в черновике нет.
            </div>
          )}
        </div>
        {selectedTrack ? (
          <>
            <Input
              key={coverFileInputKey}
              type="file"
              accept="image/jpeg,image/jpg,image/png"
              onChange={(e) => handleCoverFileChange(e, selectedTrack.id)}
              disabled={uploadingCoverId === selectedTrack.id}
              className="cursor-pointer max-w-md"
            />
            {uploadingCoverId === selectedTrack.id && (
              <p className="text-xs text-muted-foreground">Загрузка...</p>
            )}
          </>
        ) : selectedUploadDraft ? (
          uploadDraftMediaEditable(selectedUploadDraft) ? (
            <>
              <Input
                key={draftCoverFileInputKey}
                type="file"
                accept="image/jpeg,image/jpg,image/png"
                onChange={(e) =>
                  handleUploadDraftCoverFileChange(e, selectedUploadDraft.id)
                }
                disabled={uploadingDraftCoverId === selectedUploadDraft.id}
                className="cursor-pointer max-w-md"
              />
              {uploadingDraftCoverId === selectedUploadDraft.id && (
                <p className="text-xs text-muted-foreground">Загрузка...</p>
              )}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              Файл обложки нельзя изменить: черновик финализирован, истёк или отменён.
            </p>
          )
        ) : null}
      </div>

      {selectedUploadDraft?.kind === "single" ? (
        <div className="md:col-span-2 space-y-2">
          <Label>WAV (загрузить или заменить)</Label>
          {selectedUploadDraft.audioRelPath ? (
            <p className="text-xs text-muted-foreground">WAV уже есть в черновике</p>
          ) : (
            <p className="text-xs text-amber-700 dark:text-amber-300">WAV в черновике не загружен</p>
          )}
          {uploadDraftMediaEditable(selectedUploadDraft) ? (
            <>
              <Input
                key={draftAudioFileInputKey}
                type="file"
                accept=".wav,audio/wav,audio/x-wav"
                onChange={(e) =>
                  handleUploadDraftAudioFileChange(e, selectedUploadDraft.id)
                }
                disabled={uploadingDraftAudioId === selectedUploadDraft.id}
                className="cursor-pointer max-w-md"
              />
              {uploadingDraftAudioId === selectedUploadDraft.id && (
                <p className="text-xs text-muted-foreground">Загрузка...</p>
              )}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              WAV нельзя изменить: черновик финализирован, истёк или отменён.
            </p>
          )}
        </div>
      ) : selectedUploadDraft?.kind === "album" ? (
        <p className="md:col-span-2 text-xs text-muted-foreground">
          Для черновика альбома WAV загружается отдельно по каждому треку в кабинете пользователя.
        </p>
      ) : null}

  <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 border-t pt-4">
    <div className="space-y-2">
      <Label htmlFor="admin-track-owner-email">Пользователь (email)</Label>
      <div className="flex flex-col sm:flex-row gap-2">
        <Input
          id="admin-track-owner-email"
          type="email"
          autoComplete="off"
          className="font-mono text-sm"
          value={trackDraft.userId}
          onChange={(e) =>
            setTrackDraft((d) => (d ? { ...d, userId: e.target.value } : d))
          }
          placeholder="email из личного кабинета"
          disabled={Boolean(selectedUploadDraft)}
        />
        <Button
          type="button"
          variant="outline"
          className="shrink-0"
          disabled={!trackDraft.userId.trim()}
          onClick={() => void handleOpenCabinetUser(trackDraft.userId)}
        >
          <Users className="h-4 w-4 mr-1" />
          Карточка пользователя
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {selectedUploadDraft
          ? "Владелец черновика задаётся при создании заявки; смена email здесь недоступна."
          : "Должен совпадать с аккаунтом в кабинете. Если у трека есть альбом, он должен принадлежать этому же пользователю."}
      </p>
    </div>
    <div className="space-y-2">
      <Label>Дата создания</Label>
      <p className="text-sm text-muted-foreground">
        {format(
          new Date(
            selectedTrack ? selectedTrack.createdAt : selectedUploadDraft!.createdAt
          ),
          "d MMM yyyy, HH:mm",
          {
            locale: ru,
          }
        )}
      </p>
    </div>
  </div>

  {selectedTrack ? (
  <div className="md:col-span-2 pt-4 border-t space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Label>Ссылки на стриминговые платформы</Label>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={resolvingTrackLinks || !trackDraft.upc.trim()}
        onClick={() => void handleResolveTrackPlatformLinks()}
      >
        {resolvingTrackLinks ? (
          <Loader2 className="h-4 w-4 mr-1 animate-spin" />
        ) : (
          <Wand2 className="h-4 w-4 mr-1" />
        )}
        {resolvingTrackLinks ? "Ищем…" : "Подтянуть по UPC"}
      </Button>
    </div>
    <p className="text-xs text-muted-foreground">
      Apple / Deezer / Яндекс / МТС - без ключей. Spotify - нужен SPOTIFY_CLIENT_ID/SECRET в
      .env. YouTube Music - опционально YOUTUBE_API_KEY. VK и Звук - вручную. Не
      забудьте сохранить трек.
    </p>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {SMARTLINK_PLATFORMS.map(({ key, label }) => (
        <div key={key} className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">{label}</span>
          <Input
            type="url"
            placeholder={`URL для ${label}`}
            value={trackDraft.platformLinks[key as keyof PlatformLinks] ?? ""}
            onChange={(e) =>
              setTrackDraft((d) =>
                d
                  ? {
                      ...d,
                      platformLinks: {
                        ...d.platformLinks,
                        [key]: e.target.value.trim() || undefined,
                      },
                    }
                  : d
              )
            }
            className="font-mono text-sm"
          />
        </div>
      ))}
    </div>
    <div className="space-y-2 sm:col-span-2">
      <Label htmlFor="admin-smart-slug">Слаг смартлинка</Label>
      <Input
        id="admin-smart-slug"
        className="font-mono max-w-md"
        value={trackDraft.smartlinkSlug}
        onChange={(e) =>
          setTrackDraft((d) =>
            d ? { ...d, smartlinkSlug: e.target.value } : d
          )
        }
        placeholder="например abc123xyz"
      />
      {trackDraft.smartlinkSlug.trim() && (
        <div className="flex items-center gap-2 mt-2">
          <Input
            readOnly
            value={getSmartlinkUrl(trackDraft.smartlinkSlug.trim())}
            className="font-mono text-sm flex-1"
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() =>
              handleCopySmartlink(trackDraft.smartlinkSlug.trim())
            }
            title="Копировать ссылку"
          >
            <Copy className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  </div>
  ) : null}
      </div>
    </TabsContent>
  )
}
