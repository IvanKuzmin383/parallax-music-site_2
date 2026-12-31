"use client"

import { useState } from "react"
import { toast } from "sonner"
import type { Track } from "@/lib/tracks"
import type { UploadDraft } from "@/lib/upload-drafts"
import { MAX_CABINET_WAV_BYTES, cabinetWavMaxSizeError } from "@/lib/cabinet-wav-upload-limits"
import { checkWavFileIsStereo } from "@/lib/wav-parse-stereo"
import { trackToDraft, type TrackDraft } from "./track-editor-model"

type MediaUploadOptions = {
  selectedTrack: Track | null
  setSelectedTrack: (track: Track) => void
  selectedUploadDraft: UploadDraft | null
  setSelectedUploadDraft: (draft: UploadDraft) => void
  setTrackDraft: (draft: TrackDraft) => void
  loadTracks: () => Promise<void>
}

export function useTrackMediaUploads({
  selectedTrack, setSelectedTrack, selectedUploadDraft, setSelectedUploadDraft, setTrackDraft, loadTracks,
}: MediaUploadOptions) {
  const [uploadingCoverId, setUploadingCoverId] = useState<string | null>(null)
  const [uploadingDraftCoverId, setUploadingDraftCoverId] = useState<string | null>(null)
  const [uploadingDraftAudioId, setUploadingDraftAudioId] = useState<string | null>(null)
  const [coverFileInputKey, setCoverFileInputKey] = useState(0)
  const [draftCoverFileInputKey, setDraftCoverFileInputKey] = useState(0)
  const [draftAudioFileInputKey, setDraftAudioFileInputKey] = useState(0)
  const [coverRefreshKey, setCoverRefreshKey] = useState<Record<string, number>>({})

  const handleCoverUpload = async (trackId: string, file: File) => {
    setUploadingCoverId(trackId)
    try {
      const formData = new FormData()
      formData.append("cover", file)
      const response = await fetch(`/api/admin/uploads/cover/${trackId}`, {
        method: "POST",
        body: formData,
        credentials: "include",
      })
      if (!response.ok) {
        const error = await response.json()
        toast.error(error.error || "Не удалось загрузить обложку")
        return
      }
      const data = await response.json()
      toast.success("Обложка успешно заменена")

      if (data.track && selectedTrack?.id === trackId) {
        setSelectedTrack(data.track)
        setTrackDraft(trackToDraft(data.track))
      }

      // Обновляем список треков
      loadTracks()

      // Обновляем ключ для принудительного обновления изображения
      setCoverRefreshKey((prev) => ({ ...prev, [trackId]: Date.now() }))

      // Сбрасываем input для возможности повторной загрузки того же файла
      setCoverFileInputKey((prev) => prev + 1)
    } catch (error) {
      toast.error("Ошибка при загрузке обложки")
    } finally {
      setUploadingCoverId(null)
    }
  }

  const handleCoverFileChange = (event: React.ChangeEvent<HTMLInputElement>, trackId: string) => {
    const file = event.target.files?.[0]
    if (!file) return
    // Проверка формата
    const ext = file.name.toLowerCase().split(".").pop()
    if (!["jpg", "jpeg", "png"].includes(ext ?? "")) {
      toast.error("Обложка должна быть в формате JPEG или PNG")
      return
    }
    // Проверка размера (20 MB)
    if (file.size > 20 * 1024 * 1024) {
      toast.error("Размер обложки не должен превышать 20 MB")
      return
    }
    handleCoverUpload(trackId, file)
  }

  const handleUploadDraftCoverUpload = async (draftId: string, file: File) => {
    setUploadingDraftCoverId(draftId)
    try {
      const formData = new FormData()
      formData.append("cover", file)
      const response = await fetch(
        `/api/admin/upload-drafts/${encodeURIComponent(draftId)}/cover`,
        { method: "POST", body: formData, credentials: "include" }
      )
      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        toast.error((error as { error?: string }).error || "Не удалось загрузить обложку")
        return
      }
      const data = (await response.json()) as { draft?: UploadDraft }
      toast.success("Обложка черновика сохранена")
      if (data.draft && selectedUploadDraft?.id === draftId) {
        setSelectedUploadDraft(data.draft)
      }
      loadTracks()
      setCoverRefreshKey((prev) => ({ ...prev, [draftId]: Date.now() }))
      setDraftCoverFileInputKey((prev) => prev + 1)
    } catch {
      toast.error("Ошибка при загрузке обложки")
    } finally {
      setUploadingDraftCoverId(null)
    }
  }

  const handleUploadDraftCoverFileChange = (
    event: React.ChangeEvent<HTMLInputElement>,
    draftId: string
  ) => {
    const file = event.target.files?.[0]
    if (!file) return
    const ext = file.name.toLowerCase().split(".").pop()
    if (!["jpg", "jpeg", "png"].includes(ext ?? "")) {
      toast.error("Обложка должна быть в формате JPEG или PNG")
      return
    }
    if (file.size > 20 * 1024 * 1024) {
      toast.error("Размер обложки не должен превышать 20 MB")
      return
    }
    void handleUploadDraftCoverUpload(draftId, file)
  }

  const handleUploadDraftAudioUpload = async (draftId: string, file: File) => {
    setUploadingDraftAudioId(draftId)
    try {
      const wavError = await checkWavFileIsStereo(file)
      if (wavError) {
        toast.error(wavError)
        return
      }
      const formData = new FormData()
      formData.append("audio", file)
      const response = await fetch(
        `/api/admin/upload-drafts/${encodeURIComponent(draftId)}/audio`,
        { method: "POST", body: formData, credentials: "include" }
      )
      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        toast.error((error as { error?: string }).error || "Не удалось загрузить WAV")
        return
      }
      const data = (await response.json()) as { draft?: UploadDraft }
      toast.success("WAV сохранён в черновик")
      if (data.draft && selectedUploadDraft?.id === draftId) {
        setSelectedUploadDraft(data.draft)
      }
      loadTracks()
      setDraftAudioFileInputKey((prev) => prev + 1)
    } catch {
      toast.error("Ошибка при загрузке WAV")
    } finally {
      setUploadingDraftAudioId(null)
    }
  }

  const handleUploadDraftAudioFileChange = (
    event: React.ChangeEvent<HTMLInputElement>,
    draftId: string
  ) => {
    const file = event.target.files?.[0]
    if (!file) return
    const ext = file.name.toLowerCase().split(".").pop()
    if (ext !== "wav") {
      toast.error("Аудио должно быть в формате WAV")
      return
    }
    if (file.size > MAX_CABINET_WAV_BYTES) {
      toast.error(cabinetWavMaxSizeError())
      return
    }
    void handleUploadDraftAudioUpload(draftId, file)
  }

  // Обе миниатюры должны обновляться при замене файла, а не при наборе текста.
  const trackCoverUrl = selectedTrack?.coverPath?.trim()
    ? `/api/admin/uploads/cover/${encodeURIComponent(selectedTrack.id)}?t=${encodeURIComponent(
        coverRefreshKey[selectedTrack.id] ?? selectedTrack.updatedAt
      )}`
    : undefined

  return {
    trackCoverUrl,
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
  }
}
