import { promises as fs } from "node:fs"
import { clientExecute, query, queryOne, withTransaction } from "./database"
import { getMasteringStorageDir, masteringVolumeId, masteringWavPath } from "./tools-mastering-storage"

type ExpiredWav = {
  user_id: string
  storage_name: string
  state: "pending" | "ready"
  size_bytes: number | string
  volume: string | null
}

type Outcome = "deleted" | "missing" | "failed" | "skipped"

async function removeExpiredWav(row: ExpiredWav): Promise<"deleted" | "missing"> {
  // Очистка не создаёт каталог заново, если том отключён.
  const dir = await getMasteringStorageDir(row.user_id)
  const file = masteringWavPath(dir, row.storage_name)
  const volume = await masteringVolumeId(dir)
  if (row.volume !== null && row.volume !== volume) throw new Error("MASTERING_VOLUME_CHANGED")

  try {
    const stat = await fs.lstat(file)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 ||
        (row.state === "ready" && stat.size !== Number(row.size_bytes))) {
      throw new Error("UNEXPECTED_MASTERING_FILE")
    }
    await fs.unlink(file)
    return "deleted"
  } catch (error) {
    // Например, удаление прошло, но предыдущий COMMIT оборвался. У старых
    // записей без идентификатора тома не делаем выводов по одному ENOENT.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" || row.volume === null) throw error
    const absent = await fs.lstat(file).then(() => false, e => e.code === "ENOENT")
    if (!absent || await masteringVolumeId(dir) !== row.volume) throw error
    return "missing"
  }
}

/** Проверяем срок заново под той же блокировкой строки, что и при выдаче мастера. */
export async function cleanupExpiredMasteringFile(id: string, manual = false, userId?: string): Promise<Outcome> {
  return withTransaction(async client => {
    const row = await queryOne<ExpiredWav>(
      `SELECT user_id, storage_name, volume, state, size_bytes FROM tools_mastering_files
       WHERE id = ? AND expires_at <= NOW()
         AND (?::boolean OR cleanup_retry_at IS NULL OR cleanup_retry_at <= NOW())
       FOR UPDATE SKIP LOCKED`,
      [id, manual], client,
    )
    if (!row || (userId !== undefined && row.user_id !== userId)) return "skipped"

    const shared = await queryOne(
      `SELECT 1 FROM tools_mastering_files WHERE lower(user_id) = lower(?)
       AND lower(storage_name) = lower(?) AND id <> ? LIMIT 1`,
      [row.user_id, row.storage_name, id], client,
    )
    let outcome: Outcome
    try {
      if (shared) throw new Error("SHARED_MASTERING_FILE")
      outcome = await removeExpiredWav(row)
    } catch {
      await clientExecute(client,
        `UPDATE tools_mastering_files SET cleanup_retry_at = NOW() + INTERVAL '15 minutes' WHERE id = ?`, [id])
      return "failed"
    }
    const removed = await clientExecute(client, "DELETE FROM tools_mastering_files WHERE id = ?", [id])
    if (removed !== 1) throw new Error("MASTERING_DELETE_NOT_CONFIRMED")
    return outcome
  })
}

/** Один ограниченный проход. Неудачные попытки попадают в конец очереди. */
export async function purgeExpiredToolsMasteringFiles(userId?: string, manual = false) {
  const scope = userId === undefined ? "" : " AND user_id = ?"
  const values = userId === undefined ? [] : [userId]
  const limit = userId !== undefined ? 10 : manual ? 200 : 50
  const rows = await query<{ id: string }>(
    `SELECT id FROM tools_mastering_files WHERE expires_at <= NOW()${scope}
       AND (?::boolean OR cleanup_retry_at IS NULL OR cleanup_retry_at <= NOW())
     ORDER BY COALESCE(cleanup_retry_at, expires_at), id LIMIT ?`,
    [...values, manual, limit],
  )
  const counts = { deleted: 0, missing: 0, failed: 0, skipped: 0 }
  for (const { id } of rows) counts[await cleanupExpiredMasteringFile(id, manual, userId)]++

  // Досрочный запуск не должен закрыть сигнал мониторинга во время паузы перед повтором.
  const pending = await queryOne<{ remaining: number; retrying: number }>(
    `SELECT COUNT(*)::int AS remaining, COUNT(cleanup_retry_at)::int AS retrying
     FROM tools_mastering_files WHERE expires_at <= NOW()${scope}`,
    values,
  )
  if (!pending) throw new Error("MASTERING_CLEANUP_NOT_CONFIRMED")
  return { ...counts, ...pending }
}
