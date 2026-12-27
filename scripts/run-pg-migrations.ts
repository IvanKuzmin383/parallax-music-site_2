/**
 * Apply SQL migrations from migrations/*.sql
 * Usage: pnpm exec tsx scripts/run-pg-migrations.ts
 * Requires: DATABASE_URL (env or .env / .env.local in project root)
 */
import fs from "fs"
import path from "path"
import { closePool } from "../lib/database"
import { applyMigrations } from "../lib/db"

/** Минимальный парсер .env - без зависимости dotenv (как у Next на сервере). */
function loadEnvFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return
  const text = fs.readFileSync(filePath, "utf8")
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eq = line.indexOf("=")
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    if (process.env[key] !== undefined) continue
    let value = line.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    process.env[key] = value
  }
}

function ensureDatabaseUrl(): void {
  if (process.env.DATABASE_URL?.trim()) return
  const root = process.cwd()
  loadEnvFile(path.join(root, ".env"))
  loadEnvFile(path.join(root, ".env.local"))
  if (!process.env.DATABASE_URL?.trim()) {
    console.error(
      "[migrate] DATABASE_URL is not set. Export it or put it in .env / .env.local"
    )
    process.exit(1)
  }
}

async function main(): Promise<void> {
  ensureDatabaseUrl()

  try {
    await applyMigrations()
  } finally {
    await closePool()
  }
  console.log("[migrate] all migrations applied")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
