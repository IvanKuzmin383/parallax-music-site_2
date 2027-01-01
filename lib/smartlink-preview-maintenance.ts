import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { execute, query } from "@/lib/database"
import { getSmartlinkById } from "@/lib/cabinet-smartlinks"
import { parseSmartlinkThemeJson } from "@/lib/smartlink-theme"
import {
  ensureSmartlinkPreviewAudio, findSmartlinkPreview, standalonePreviewInput, type PreviewInput,
} from "@/lib/smartlink-preview-audio"

type Source = { id: string; audio_path: string; smartlink_theme: string | null }
const checkAudio = promisify(execFile)

/** Последовательно, без удаления исходников. Выборка по треку включает копии из «Инструментов». */
export async function checkSmartlinkPreviews(prepare: boolean, trackId?: string) {
  const report = { ready: 0, prepared: 0, missing: [] as string[] }
  const verified = new Set<string>()
  async function check(input: PreviewInput, persist?: (file: string) => Promise<void>) {
    try {
      const current = await findSmartlinkPreview(input)
      const file = current ?? (prepare ? await ensureSmartlinkPreviewAudio(input) : null)
      if (!file) {
        report.missing.push(input.trackId)
        return
      }
      // Перед ручным удалением оригинала одного наличия файла недостаточно.
      // Читаем MP3 до конца без вывода звука, перекодирования или записи на диск.
      if (!verified.has(file)) {
        await checkAudio("ffmpeg", [
          "-nostdin", "-v", "error", "-xerror", "-threads", "1", "-protocol_whitelist", "file",
          "-f", "mp3", "-i", file, "-map", "0:a:0", "-f", "null", "-",
        ], { timeout: 15_000, windowsHide: true })
        verified.add(file)
      }
      if (prepare && persist) await persist(file)
      if (current) report.ready++
      else report.prepared++
    } catch {
      report.missing.push(input.trackId)
    }
  }

  const tracks = await query<Source>(
    `SELECT id, audio_path, smartlink_theme FROM tracks
     WHERE NULLIF(TRIM(smartlink_slug), '') IS NOT NULL${trackId ? " AND id = ?" : ""} ORDER BY id`,
    trackId ? [trackId] : [],
  )
  for (const track of tracks) {
    const theme = parseSmartlinkThemeJson(track.smartlink_theme)
    await check({ trackId: "tr-" + track.id, sourceWavPath: track.audio_path, startSec: theme.previewAudioStartSec })
  }

  const ids = await query<{ id: string }>(
    `SELECT id FROM smartlinks WHERE ${trackId
      ? "track_id = ? OR preview_audio_path = (SELECT NULLIF(audio_path, '') FROM tracks WHERE id = ?)"
      : "preview_audio_path IS NOT NULL OR track_id IS NOT NULL OR theme_json IS NOT NULL"} ORDER BY id`,
    trackId ? [trackId, trackId] : [],
  )
  for (const { id } of ids) {
    const link = await getSmartlinkById(id)
    if (!link || (!link.previewAudioPath && !link.theme.previewAudioEnabled)) continue
    const input = await standalonePreviewInput(link)
    await check(input, async file => {
      if (link.previewAudioPath === file) return
      // Параллельное редактирование не должно потерять выбранную секунду или новый файл.
      const count = await execute(
        `UPDATE smartlinks SET preview_audio_path = ?, updated_at = NOW()
          WHERE id = ? AND preview_audio_path IS NOT DISTINCT FROM ?
            AND date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', ?::timestamptz)`,
        [file, link.id, link.previewAudioPath, link.updatedAt],
      )
      if (count !== 1) throw new Error("Smartlink changed")
    })
  }
  return report
}
