import { constants, promises as fs } from "node:fs"
import type { PoolClient } from "pg"
import { queryOne, withTransaction } from "./database"

/** Только новые назначения с серверным UUID. Пустой WAV нужен для слота albums/init. */
export type NewMediaFile = { source: string | null; destination: string }

export async function withNewMediaFiles<T extends { ok: boolean }>(
  id: string,
  files: readonly NewMediaFile[],
  write: (client: PoolClient) => Promise<T>,
  removeOrphaned: (file: string, id: string) => Promise<void>,
): Promise<T> {
  if (!files.length) return withTransaction(write)
  const created: string[] = []
  const key = files[0].destination
  let saved = false
  let committing = false
  try {
    // Копируем до взятия блокировок. Файл до записи в БД недоступен через кабинет.
    for (const { source, destination } of files) {
      if (source === null) await fs.writeFile(destination, "", { flag: "wx" })
      else await fs.copyFile(source, destination, constants.COPYFILE_EXCL)
      created.push(destination)
    }
    const result = await withTransaction(async client => {
      // Ключ уникален для всей партии. При обрыве связи он удерживается до конца COMMIT.
      await queryOne("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [key], client)
      const result = await write(client)
      committing = true
      return result
    })
    committing = false
    saved = result.ok
    return result
  } finally {
    if (!saved && created.length) {
      // Проверка ссылок обязательно выполняется после завершения транзакции,
      // отдельным запросом с новым снимком. При неопределённости сохраняем файл.
      if (!committing || await transactionFinished(key, id)) {
        for (const file of created) await removeOrphaned(file, id)
      }
    }
  }
}

async function transactionFinished(key: string, id: string): Promise<boolean> {
  try {
    const row = await queryOne<{ finished: boolean }>(
      "SELECT pg_try_advisory_xact_lock(hashtextextended(?, 0)) AS finished", [key],
    )
    if (row?.finished === true) return true
  } catch {
    // Не подменяем ошибку сохранения ошибкой проверки.
  }
  console.error("[media] Upload commit could not be verified", { id })
  return false
}
