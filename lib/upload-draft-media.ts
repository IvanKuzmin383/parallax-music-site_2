import { randomUUID } from "node:crypto"
import { unlink } from "node:fs/promises"
import path from "node:path"
import type { PoolClient } from "pg"
import { checkDraftAudioRelPath } from "./cabinet-chunk-uploads"
import { queryOne, withTransaction } from "./database"
import { withNewMediaFiles } from "./new-media-files"
import {
  createUploadDraft, getUploadDraftsDir, hasDraftReference, unlinkUnusedDraftFile, updateUploadDraft,
  type UploadDraft, type UploadDraftUpdate,
} from "./upload-drafts"

// Имена в payload могут приходить от клиента. Удаляем только файлы нашего формата
// непосредственно в каталоге временных загрузок и только после проверки всех черновиков.
async function removeUnusedDraftFile(dir: string, name: string, id: string) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(wav|jpg|jpeg|png)$/i.test(name)) return
  await unlinkUnusedDraftFile(dir, name, id)
}

export class DraftMediaConflict extends Error {}

/** Копии создаются только после всех проверок запроса. WAV из чанков уже загружен
 * ранее, поэтому при отказе сохраняем и сам файл, и возможность привязать его снова. */
export class UploadDraftMedia {
  private copies: { source: string; name: string }[] = []
  private claim?: { userId: string; name: string }

  add(source: string, extension: string) {
    if (!/^(wav|jpg|jpeg|png)$/i.test(extension)) throw new Error("Неверный формат файла черновика")
    const name = `${randomUUID()}.${extension}`
    this.copies.push({ source, name })
    return name
  }

  async claimAudio(userId: string, name: string) {
    const result = await checkDraftAudioRelPath(userId, name)
    if (result.ok) this.claim = { userId, name: result.relPath }
    return result
  }

  create(input: Parameters<typeof createUploadDraft>[0]) {
    return this.save("new", client => createUploadDraft(input, client), [])
  }

  update(draft: UploadDraft, partial: UploadDraftUpdate) {
    return this.save(draft.id, client => updateUploadDraft(draft.id, partial, client), [
      "audioRelPath" in partial ? draft.audioRelPath : undefined,
      "coverRelPath" in partial ? draft.coverRelPath : undefined,
    ])
  }

  updateAlbumAudio(draft: UploadDraft, tempId: string, name: string) {
    const previous: (string | undefined)[] = []
    return this.save(draft.id, client => updateUploadDraft(draft.id, current => {
      // Пока шла загрузка, могли сохраниться другие треки. Меняем только свой
      // элемент массива, заново прочитанного под блокировкой строки черновика.
      if (current.userId !== draft.userId || current.kind !== "album" ||
          !["collecting", "awaiting_payment", "paid"].includes(current.status)) {
        throw new DraftMediaConflict("Этот черновик больше нельзя редактировать")
      }
      const tracks = Array.isArray(current.payload.albumTracks) ? [...current.payload.albumTracks] : []
      const idx = tracks.findIndex(track => String(track?.tempId ?? "").trim() === tempId)
      if (idx < 0) throw new DraftMediaConflict("Трек черновика не найден")
      previous.push(tracks[idx].audioRelPath)
      tracks[idx] = { ...tracks[idx], audioRelPath: name }
      return { payload: { ...current.payload, albumTracks: tracks } }
    }, client), previous)
  }

  private async save(
    id: string, write: (client: PoolClient) => Promise<UploadDraft | null>,
    previous: (string | undefined)[],
  ) {
    // Текстовые правки не требуют доступного тома с загрузками.
    if (!this.copies.length && !this.claim && !previous.some(Boolean)) {
      const draft = await withTransaction(write)
      if (!draft) throw new Error("Не удалось сохранить черновик")
      return draft
    }
    const dir = await getUploadDraftsDir()
    const files = this.copies.map(({ source, name }) => ({ source, destination: path.join(dir, name) }))
    const claim = this.claim
    const result = await withNewMediaFiles(id, files, async client => {
      if (claim) {
        // Между проверкой владельца и сохранением другой запрос мог уже привязать WAV.
        await queryOne("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [path.join(dir, claim.name)], client)
        const valid = await checkDraftAudioRelPath(claim.userId, claim.name)
        if (!valid.ok || await hasDraftReference(claim.name, client)) {
          throw new Error("Файл аудио уже привязан к черновику")
        }
      }
      const draft = await write(client)
      if (!draft) throw new Error("Не удалось сохранить черновик")
      return { ok: true, draft }
    }, (file, key) => removeUnusedDraftFile(dir, path.basename(file), key))

    if (claim) {
      await unlink(path.join(dir, claim.name + ".owner")).catch(error => {
        if (error.code !== "ENOENT") console.error("[upload-drafts] Owner cleanup failed", { id, code: error.code })
      })
    }
    for (const name of new Set(previous)) {
      if (name) await removeUnusedDraftFile(dir, name, id)
    }
    return result.draft
  }
}
