import fs from "fs"
import path from "path"
import { getPool, withTransaction } from "./database"
import { backfillTrackAcceptancesWithCurrentOffer } from "./legal-acceptance"

let initPromise: Promise<void> | null = null

/**
 * В режиме verify веб-процесс только проверяет версии схемы. Изменения выполняет db:migrate.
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

  await checkOrApplyMigrations()

  try {
    const n = await withTransaction(async (client) => backfillTrackAcceptancesWithCurrentOffer(client))
    if (n > 0) {
      console.log("[db] Backfilled legal acceptance events for tracks:", n)
    }
  } catch (e) {
    console.error("[db] legal acceptance backfill failed:", e)
  }

  if (process.env.NODE_ENV === "development") {
    console.log("[db] PostgreSQL connected")
  }
}

async function checkOrApplyMigrations(): Promise<void> {
  const mode = process.env.DB_MIGRATION_MODE ?? "apply"
  if (mode !== "verify" && mode !== "apply") throw new Error("[db] Invalid DB_MIGRATION_MODE")
  const migrationsDir = path.join(process.cwd(), "migrations")
  if (!fs.existsSync(migrationsDir)) {
    if (mode === "verify") throw new Error("[db] Missing migrations directory")
    console.warn("[db] migrations/ not found, skipping schema apply")
    return
  }

  const pool = getPool()
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()
  if (mode === "verify") {
    if (!files.length) throw new Error("[db] No SQL migrations found")
    const result = await pool.query<{ id: string }>("SELECT id FROM public.schema_migrations")
    const applied = new Set(result.rows.map((row) => row.id))
    const pending = files.filter((file) => !applied.has(file.slice(0, -4)))
    if (pending.length) throw new Error(`[db] Run db:migrate before starting: ${pending.join(", ")}`)
    return
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  for (const file of files) {
    const id = file.replace(/\.sql$/, "")
    const applied = await pool.query(`SELECT 1 FROM schema_migrations WHERE id = $1`, [id])
    if (applied.rowCount && applied.rowCount > 0) continue

    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8")
    console.log(`[db] applying migration ${file}`)
    await pool.query(sql)
    await pool.query(`INSERT INTO schema_migrations (id) VALUES ($1)`, [id])
  }
}
