import { createHash } from "node:crypto"
import { parseCoverAiLevel } from "@/lib/cover-ai-level"
import { query, queryOne, withTransaction } from "@/lib/database"
import { tryCreateReleaseEntityVersion } from "@/lib/release-entity-versions"
import { rowToTrack, type TrackRow } from "@/lib/tracks"

type SingleRow = TrackRow & {
  release_title: string | null
  cover_ai: string | null
  release_updated: string | null
}

// Старые синглы могут не иметь записи releases. Не подменяем пропуски ответами за артиста.
const singles = `
  SELECT t.*, r.title AS release_title, r.cover_created_with_ai AS cover_ai,
         r.updated_at AS release_updated
    FROM tracks t LEFT JOIN releases r ON r.id = t.release_id
   WHERE t.status = 'on_moderation' AND t.album_id IS NULL
     AND (t.release_id IS NULL OR (
       r.kind = 'single' AND r.status = 'on_moderation' AND r.album_id IS NULL
       AND lower(r.user_id) = lower(t.user_id)
       AND NOT EXISTS (SELECT 1 FROM tracks sibling WHERE sibling.release_id = r.id AND sibling.id <> t.id)
     ))`

export function dmbSingle(row: SingleRow) {
  const t = rowToTrack(row)
  const data = {
    id: t.id, releaseId: t.releaseId, status: t.status,
    releaseTitle: row.release_title?.trim() || t.trackName,
    trackName: t.trackName, trackVersion: t.trackVersion, artistName: t.artistName,
    labelName: t.labelName, genre: t.genre, catalogNumber: t.catalogNumber,
    releaseDate: t.releaseDate, originalReleaseDate: t.originalReleaseDate,
    transferFromOtherDistributor: t.transferFromOtherDistributor,
    upc: t.upc, isrc: t.isrc, streamingScope: row.streaming_scope,
    musicAuthor: t.musicAuthor, lyricsAuthor: t.lyricsAuthor, lyricsText: t.lyricsText,
    lyricsLanguage: t.lyricsLanguage, isInstrumental: t.isInstrumental,
    hasExplicitLanguage: t.hasExplicitLanguage, tiktokSoundStartSec: t.tiktokSoundStartSec,
    aiLabeling: t.aiLabeling, coverCreatedWithAi: parseCoverAiLevel(row.cover_ai),
    hasAudio: !!t.audioPath?.trim(), hasCover: !!t.coverPath?.trim(),
  }
  // Никаких путей, личных данных владельца, текста внутренних заметок или ключей в ответе.
  const revision = createHash("sha256")
    .update(JSON.stringify([data, t.updatedAt, row.release_updated, t.audioPath, t.coverPath]))
    .digest("hex")
  return { ...data, revision }
}

export async function readDmbSingles(id: string | null, offset: number) {
  if (id) {
    const row = await queryOne<SingleRow>(singles + " AND t.id = ?", [id])
    return row ? { track: dmbSingle(row) } : null
  }
  const limit = 100
  const rows = await query<SingleRow>(
    singles + " ORDER BY t.release_date ASC NULLS LAST, t.id LIMIT ? OFFSET ?", [limit + 1, offset]
  )
  return { tracks: rows.slice(0, limit).map(dmbSingle), hasMore: rows.length > limit }
}

type Assignment = { id: string; revision: string; catalogNumber: string }

export function assignmentDecision(
  current: Pick<ReturnType<typeof dmbSingle>, "catalogNumber" | "revision">,
  request: Assignment,
) {
  if (current.catalogNumber === request.catalogNumber) return "already_saved"
  if (current.catalogNumber?.trim() || current.revision !== request.revision) return "conflict"
  return "save"
}

export async function assignDmbCatalog(input: Assignment) {
  const result = await withTransaction(async client => {
    // Конкурирующие вызовы v2 для одного артикула сериализуются. Порядок блокировок - релиз, трек.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["dmb:" + input.catalogNumber])
    await client.query("SELECT id FROM releases WHERE id = (SELECT release_id FROM tracks WHERE id = $1) FOR UPDATE", [input.id])
    const row = await queryOne<SingleRow>(singles + " AND t.id = ? FOR UPDATE OF t", [input.id], client)
    if (!row) return null
    const decision = assignmentDecision(dmbSingle(row), input)
    if (decision === "conflict") return null
    if (decision === "already_saved") return { saved: false, releaseId: row.release_id }
    const occupied = await queryOne("SELECT id FROM tracks WHERE upper(trim(catalog_number)) = ? LIMIT 1", [input.catalogNumber], client)
    if (occupied) return null
    // Здесь меняется исключительно артикул, без смены статуса и операций со смартлинком.
    await client.query("UPDATE tracks SET catalog_number = $1, updated_at = NOW() WHERE id = $2", [input.catalogNumber, input.id])
    return { saved: true, releaseId: row.release_id }
  })
  if (result?.saved && result.releaseId) {
    await tryCreateReleaseEntityVersion({
      releaseId: result.releaseId, reason: "admin_edit", actor: "admin", note: "ДМБ v2 - артикул сингла",
    })
  }
  return result ? { id: input.id, catalogNumber: input.catalogNumber } : null
}
