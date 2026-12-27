import { createHash, randomUUID } from "node:crypto"
import { constants, createReadStream, promises as fs } from "node:fs"
import type { PoolClient } from "pg"
import { execute, query, queryOne, withTransaction } from "@/lib/database"
import { cleanupExpiredMasteringFile, purgeExpiredToolsMasteringFiles } from "./tools-mastering-cleanup"
import { getMasteringStorageDir, masteringVolumeId, masteringWavPath, prepareMasteringStorage } from "./tools-mastering-storage"
import { consumeLockedMasteringDownload, getToolsMasteringEntitlement, lockMasteringEntitlement } from "./tools-mastering-entitlement"
import { TOOLS_MASTERING_FILE_TTL_DAYS } from "@/lib/tools-mastering-pricing"

export { TOOLS_MASTERING_FILE_TTL_DAYS }

export type ToolsMasteringFileUsed = "free" | "credit"

export type ToolsMasteringFile = {
  id: string
  userId: string
  fileName: string
  volume?: string | null
  contentSha256: string | null
  storageName: string
  sizeBytes: number
  used: ToolsMasteringFileUsed
  createdAt: string
  expiresAt: string
}

type FileRow = {
  id: string
  user_id: string
  file_name: string
  volume: string | null
  content_sha256: string | null
  storage_name: string
  size_bytes: string | number
  used: string
  created_at: string
  expires_at: string
}

function rowToFile(row: FileRow): ToolsMasteringFile {
  return {
    id: row.id,
    userId: row.user_id,
    fileName: row.file_name,
    volume: row.volume,
    contentSha256: row.content_sha256,
    storageName: row.storage_name,
    sizeBytes: Number(row.size_bytes) || 0,
    used: row.used === "credit" ? "credit" : "free",
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  }
}

export function sanitizeMasteringDownloadName(raw: string): string {
  const base = raw
    .replace(/\.wav$/i, "")
    .replace(/[^\w\-а-яА-ЯёЁ .]+/gi, "_")
    .trim()
    .slice(0, 80)
  return `${base || "master"}.wav`
}

export async function getToolsMasteringFileForUser(
  id: string,
  userId: string,
): Promise<ToolsMasteringFile | null> {
  const row = await queryOne<FileRow>(
    `SELECT * FROM tools_mastering_files
     WHERE id = ? AND user_id = ? AND state = 'ready' AND expires_at > NOW()`,
    [id, userId],
  )
  return row ? rowToFile(row) : null
}

export async function listToolsMasteringFilesForUser(userId: string): Promise<ToolsMasteringFile[]> {
  await purgeExpiredToolsMasteringFiles(userId)
  const rows = await query<FileRow>(
    `SELECT * FROM tools_mastering_files
     WHERE user_id = ? AND state = 'ready' AND expires_at > NOW()
     ORDER BY created_at DESC
     LIMIT 50`,
    [userId],
  )
  return rows.map(rowToFile)
}

type SaveInput = { userId: string; fileName: string; tempFilePath: string; sizeBytes: number }

async function existingMaster(userId: string, digest: string, client?: PoolClient) {
  const row = await queryOne<FileRow>(
    `SELECT * FROM tools_mastering_files
     WHERE user_id = ? AND content_sha256 = ? AND state = 'ready' AND expires_at > NOW()
     ORDER BY expires_at DESC LIMIT 1` + (client ? " FOR UPDATE" : ""), [userId, digest], client)
  if (!row) return null
  const dir = await getMasteringStorageDir(userId)
  if (await masteringVolumeId(dir) !== row.volume) throw new Error("MASTERING_VOLUME_CHANGED")
  const stat = await fs.lstat(masteringWavPath(dir, row.storage_name))
  if (!stat.isFile() || stat.nlink !== 1 || stat.size !== Number(row.size_bytes)) throw new Error("MASTERING_FILE_UNAVAILABLE")
  return rowToFile(row)
}

/** Ошибка COMMIT может означать потерю ответа. Готовую копию никогда не трогаем. */
async function discardPending(id: string) {
  try {
    const changed = await execute(
      "UPDATE tools_mastering_files SET expires_at = NOW() WHERE id = ? AND state = 'pending'", [id])
    if (changed) await cleanupExpiredMasteringFile(id)
  } catch {
    // При недоступной БД запись остаётся видимой для плановой очистки через час.
    console.error("[tools-mastering-files] cleanup deferred", { id })
  }
}

/** До подтверждения записи на диске нет списания. Файл скрыт до фиксации транзакции. */
export async function saveToolsMasteringFile(input: SaveInput) {
  const { userId, fileName, tempFilePath, sizeBytes } = input
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(tempFilePath)) hash.update(chunk)
  const digest = hash.digest("hex")
  // Повтор после потери ответа доступен и при нуле оставшихся кредитов.
  const existing = await existingMaster(userId, digest)
  const entitlement = await getToolsMasteringEntitlement(userId)
  if (existing) return { ok: true, file: existing, entitlement, reused: true } as const
  if (!entitlement.canDownload) {
    // Параллельная выдача могла израсходовать последнюю попытку между двумя запросами.
    const saved = await existingMaster(userId, digest)
    if (saved) return { ok: true, file: saved, entitlement, reused: true } as const
    return { ok: false, error: "payment_required", entitlement } as const
  }

  const { dir, volume } = await prepareMasteringStorage(userId)
  const id = randomUUID()
  const storageName = id + ".wav"
  const destination = masteringWavPath(dir, storageName)
  const inserted = await execute(
    `INSERT INTO tools_mastering_files
      (id, user_id, file_name, storage_name, size_bytes, state, volume, content_sha256, expires_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, NOW() + INTERVAL '1 hour')`,
    [id, userId, fileName, storageName, sizeBytes, volume, digest])
  if (inserted !== 1) throw new Error("MASTERING_RESERVATION_FAILED")

  let destinationExists = false
  try {
    // Долгая запись WAV выполняется без блокировки кошелька и соединения с БД.
    await fs.copyFile(tempFilePath, destination, constants.COPYFILE_EXCL).catch(error => {
      destinationExists = error.code === "EEXIST"
      throw error
    })
    const handle = await fs.open(destination, "r+")
    try {
      if ((await handle.stat()).size !== sizeBytes) throw new Error("INCOMPLETE_MASTERING_FILE")
      await handle.sync()
    } finally {
      await handle.close()
    }

    const result = await withTransaction(async client => {
      const current = await lockMasteringEntitlement(client, userId, entitlement.priceRub)
      if (!current) return { ok: false, error: "user_not_found" } as const
      // Параллельная загрузка тех же байтов могла завершиться во время копирования.
      const duplicate = await existingMaster(userId, digest, client)
      if (duplicate) return { ok: true, file: duplicate, entitlement: current, reused: true } as const
      if (!current.canDownload) return { ok: false, error: "payment_required", entitlement: current } as const

      const pending = await queryOne(
        `SELECT id FROM tools_mastering_files WHERE id = ? AND user_id = ?
         AND state = 'pending' AND expires_at > NOW() FOR UPDATE`, [id, userId], client)
      if (!pending || await masteringVolumeId(dir) !== volume) throw new Error("MASTERING_STORAGE_CHANGED")
      const stat = await fs.lstat(destination)
      if (!stat.isFile() || stat.nlink !== 1 || stat.size !== sizeBytes) throw new Error("INCOMPLETE_MASTERING_FILE")
      const consumed = await consumeLockedMasteringDownload(client, userId, current)
      const row = await queryOne<FileRow>(
        `UPDATE tools_mastering_files SET used = ?, state = 'ready', created_at = NOW(),
         expires_at = NOW() + ?::int * INTERVAL '1 day'
         WHERE id = ? AND user_id = ? AND state = 'pending' RETURNING *`,
        [consumed.used, TOOLS_MASTERING_FILE_TTL_DAYS, id, userId], client)
      if (!row) throw new Error("MASTERING_SAVE_CONFLICT")
      return { ok: true, file: rowToFile(row), entitlement: consumed.entitlement, reused: false } as const
    })
    if (!result.ok || result.reused) await discardPending(id)
    return result
  } catch (error) {
    if (destinationExists) {
      // COPYFILE_EXCL отказал до записи. Существующий WAV не принадлежит этой попытке.
      await execute("DELETE FROM tools_mastering_files WHERE id = ? AND state = 'pending'", [id])
    } else {
      await discardPending(id)
    }
    throw error
  }
}
