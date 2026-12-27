import { randomUUID } from "node:crypto"
import { lstat, mkdir, readdir, realpath, rename, rmdir, unlink } from "node:fs/promises"
import path from "node:path"
import { clientExecute, clientQuery, execute, query, withTransaction } from "./database"
import type { ParsedMultipartFile } from "./node-streaming-multipart"
import { getUploadsBasePath } from "./tracks"

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const fileName = /^track-[1-9]\d?\.wav$/

type Batch = {
  id: string
  root: string
  uploadDir: string
  volume: string
}

type CleanupRow = {
  id: string
  volume: string
  order_id: string | null
  reason: "upload_failed" | "declined"
}

async function volumeId(root: string) {
  const stat = await lstat(root, { bigint: true })
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("UNSAFE_MASTERING_ROOT")
  return `${await realpath(root)}:${stat.dev}:${stat.ino}`
}

function batchDirectory(root: string, id: string, staged: boolean): string {
  if (!uuid.test(id)) throw new Error("INVALID_MASTERING_ID")
  return path.join(root, staged ? `.incoming-${id}` : id)
}

async function mediaRoot() {
  return path.join(await getUploadsBasePath(), "ai-mastering-orders")
}

/** Отдельный закрытый каталог на том же томе, что и готовые заказы. */
export async function beginMasteringUpload(): Promise<Batch> {
  const root = await mediaRoot()
  await mkdir(root, { recursive: true })
  const volume = await volumeId(root)
  const id = randomUUID()
  const uploadDir = batchDirectory(root, id, true)
  await execute("INSERT INTO ai_mastering_uploads (id, volume) VALUES (?, ?)", [id, volume])
  try {
    await mkdir(uploadDir, { mode: 0o700 })
  } catch (error) {
    // Не удалять каталог, который не удалось эксклюзивно создать.
    await execute("DELETE FROM ai_mastering_uploads WHERE id = ?", [id])
    throw error
  }
  return { id, root, uploadDir, volume }
}

/** Не копируем WAV второй раз. Исходники и готовые файлы лежат на одном томе. */
export async function publishMasteringFiles(batch: Batch, orderId: string, files: ParsedMultipartFile[]) {
  const target = batchDirectory(batch.root, orderId, false)
  if (batch.uploadDir !== batchDirectory(batch.root, batch.id, true) ||
      await volumeId(batch.root) !== batch.volume) throw new Error("MASTERING_VOLUME_CHANGED")
  const dir = await lstat(batch.uploadDir)
  if (!dir.isDirectory() || dir.isSymbolicLink()) throw new Error("INVALID_MASTERING_FOLDER")
  for (const [index, file] of files.entries()) {
    if (path.dirname(file.tempFilePath) !== batch.uploadDir || !isPart(path.basename(file.tempFilePath))) {
      throw new Error("INVALID_MASTERING_PART")
    }
    const current = await lstat(file.tempFilePath)
    if (!current.isFile() || current.size !== file.size) throw new Error("INVALID_MASTERING_SIZE")
    await rename(file.tempFilePath, path.join(batch.uploadDir, `track-${index + 1}.wav`))
  }
  const contents = await readdir(batch.uploadDir)
  if (!files.length || contents.length !== files.length || !contents.every((name) => fileName.test(name))) {
    throw new Error("INVALID_MASTERING_BATCH")
  }
  const existing = await lstat(target).catch((error: unknown) => {
    if (!missing(error)) throw error
    return null
  })
  if (existing) throw new Error("MASTERING_FOLDER_EXISTS")
  await rename(batch.uploadDir, target)
}

function isPart(name: string) {
  return name.endsWith(".part") && uuid.test(name.slice(0, -5))
}

function missing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT"
}

/** Никаких рекурсивных удалений. Незнакомое содержимое оставляем для сверки. */
export async function removeMasteringBatch(root: string, row: CleanupRow) {
  if (row.reason !== "upload_failed" && row.reason !== "declined") throw new Error("MASTERING_REVIEW_REQUIRED")
  if (await volumeId(root) !== row.volume) throw new Error("MASTERING_VOLUME_CHANGED")
  const staged = row.reason === "upload_failed"
  const dir = batchDirectory(root, staged ? row.id : row.order_id || "", staged)
  try {
    const info = await lstat(dir)
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("UNSAFE_MASTERING_DIR")
  } catch (error) {
    if (missing(error)) return
    throw error
  }
  const files = await readdir(dir, { withFileTypes: true })
  if (!files.every((entry) => entry.isFile() && (fileName.test(entry.name) || (staged && isPart(entry.name))))) {
    throw new Error("UNKNOWN_MASTERING_CONTENTS")
  }
  for (const file of files) await unlink(path.join(dir, file.name))
  await rmdir(dir)
}

export async function publishMasteringUpload(batch: Batch, orderId: string, files: ParsedMultipartFile[]) {
  const linked = await execute(
    "UPDATE ai_mastering_uploads SET order_id = ? WHERE id = ? AND order_id IS NULL AND reason IS NULL",
    [orderId, batch.id]
  )
  if (!linked) throw new Error("MASTERING_UPLOAD_NOT_FOUND")
  await publishMasteringFiles(batch, orderId, files)
}

async function cleanupOne(id: string, root: string) {
  return withTransaction(async (client) => {
    const [row] = await clientQuery<CleanupRow>(
      client,
      `SELECT * FROM ai_mastering_uploads WHERE id = ? AND cleanup_after <= NOW()
       AND reason IS NOT NULL FOR UPDATE SKIP LOCKED`,
      [id]
    )
    if (!row) return "skipped"
    if (row.reason === "declined") {
      // Только ветка гарантированного отказа до списания. Любая неоднозначность
      // (включая исполнение за 0 ₽) блокирует удаление.
      const [safe] = await clientQuery<{ id: string }>(
        client,
        `SELECT id FROM orders o WHERE id = ? AND order_type = 'ai_mastering'
           AND status = 'failed' AND payment_id IS NULL AND paid_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM wallet_order_fulfillments WHERE order_id = o.id)
           AND NOT EXISTS (SELECT 1 FROM service_fulfillments WHERE order_id = o.id)
           AND NOT EXISTS (SELECT 1 FROM cabinet_balance_transactions
               WHERE operation_key = o.id OR (operation_key IS NULL AND type = 'service_payment'
                  AND note = 'Оплата услуги с баланса (заказ ' || o.id || ')'))
         FOR UPDATE`,
        [row.order_id]
      )
      if (!safe) {
        await clientExecute(client,
          "UPDATE ai_mastering_uploads SET cleanup_after = NULL WHERE id = ?", [id])
        return "review"
      }
    }
    try {
      await removeMasteringBatch(root, row)
    } catch {
      await clientExecute(client,
        `UPDATE ai_mastering_uploads SET attempts = attempts + 1,
          cleanup_after = NOW() + INTERVAL '15 minutes' WHERE id = ?`, [id])
      return "failed"
    }
    await clientExecute(client, "DELETE FROM ai_mastering_uploads WHERE id = ?", [id])
    return "removed"
  })
}

/** Ошибка очистки не должна менять уже известный результат оплаты. */
export async function finishMasteringUpload(batch: Batch, published: boolean) {
  try {
    if (!published) {
      await withTransaction(async (client) => {
        await clientExecute(client, `UPDATE ai_mastering_uploads
          SET reason = 'upload_failed', cleanup_after = NOW() WHERE id = ? AND reason IS NULL`, [batch.id])
        await clientExecute(client, `UPDATE orders SET status = 'failed'
          WHERE id = (SELECT order_id FROM ai_mastering_uploads WHERE id = ? AND reason = 'upload_failed')
            AND status = 'pending' AND order_type = 'ai_mastering' AND payment_id IS NULL AND paid_at IS NULL`,
          [batch.id])
      })
    }
    const outcome = await cleanupOne(batch.id, batch.root)
    if (outcome === "failed" || outcome === "review") {
      console.error("[ai-mastering] cleanup requires attention", batch.id, outcome)
    }
  } catch {
    console.error("[ai-mastering] cleanup not confirmed", batch.id)
  }
}

export async function retryMasteringCleanup(storageRoot?: string) {
  const root = storageRoot ?? await mediaRoot()
  const ids = await query<{ id: string }>(
    "SELECT id FROM ai_mastering_uploads WHERE cleanup_after <= NOW() ORDER BY cleanup_after LIMIT 25"
  )
  const counts = { removed: 0, failed: 0, review: 0, skipped: 0 }
  for (const { id } of ids) counts[await cleanupOne(id, root)]++
  return counts
}
