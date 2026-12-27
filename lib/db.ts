import fs from "fs"
import path from "path"
import { withTransaction } from "./database"

let initPromise: Promise<void> | null = null

/**
 * При старте сервера: применить SQL-миграции.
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

  await applyMigrations()

  if (process.env.NODE_ENV === "development") {
    console.log("[db] PostgreSQL connected")
  }
}

// Один порядок миграций для веб-процесса и CLI. Блокировка снимается при COMMIT или ROLLBACK.
export async function applyMigrations(): Promise<void> {
  const migrationsDir = path.join(process.cwd(), "migrations")
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()
  if (!files.length) throw new Error("[db] No SQL migrations found")

  const applied = await withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(706154, 1)")
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    const result = await client.query<{ id: string }>("SELECT id FROM schema_migrations")
    return new Set(result.rows.map((row) => row.id))
  })

  for (const file of files) {
    const id = file.replace(/\.sql$/, "")
    if (applied.has(id)) continue
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8")
    await withTransaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(706154, 1)")
      // Другой процесс мог выполнить этот файл, пока мы ждали блокировку.
      const current = await client.query("SELECT 1 FROM schema_migrations WHERE id = $1", [id])
      if (current.rows.length) return
      console.log(`[db] applying migration ${file}`)
      await client.query(sql)
      await client.query("INSERT INTO schema_migrations (id) VALUES ($1)", [id])
    })
  }
}
