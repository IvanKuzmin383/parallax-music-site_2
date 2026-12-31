import fs from "fs"
import path from "path"
import { getPool } from "./database"

let initPromise: Promise<void> | null = null

/**
 * Аварийный запуск только на восстановленной схеме 8dc313b, без миграций и заполнения акцептов.
 */
export function initDatabase(): Promise<void> {
  if (!initPromise) {
    initPromise = runInit().catch((err) => {
      initPromise = null
      throw err
    })
  }
  return initPromise
}

async function runInit(): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error("[db] DATABASE_URL is required (PostgreSQL)")
  }

  if (process.env.DB_MIGRATION_MODE !== "verify") throw new Error("[db] Rollback requires DB_MIGRATION_MODE=verify")
  const dir = path.join(process.cwd(), "migrations")
  const files = fs.readdirSync(dir).filter(file => file.endsWith(".sql"))
  if (!files.includes("013_album_smartlink.sql")) throw new Error("[db] Wrong rollback migration files")
  const result = await getPool().query<{ id: string }>("SELECT id FROM public.schema_migrations")
  const applied = new Set(result.rows.map(row => row.id))
  if (files.length !== applied.size || files.some(file => !applied.has(file.slice(0, -4)))) {
    throw new Error("[db] Rollback requires the matching pre-upgrade snapshot")
  }
}
