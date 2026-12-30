// node --import tsx scripts/check-runtime-migrations.mjs
import assert from "node:assert/strict"
import { readdirSync } from "node:fs"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
process.env.DATABASE_URL = "postgresql://localhost:1/test"
process.env.DB_MIGRATION_MODE = "verify"
const { getPool } = require("../lib/database.ts")
const { initDatabase } = require("../lib/db.ts")
const files = readdirSync("migrations").filter((file) => file.endsWith(".sql"))
let rows = files.slice(1).map((file) => ({ id: file.slice(0, -4) }))
let checks = 0
const pool = getPool()
pool.query = async (sql) => {
  assert.equal(sql, "SELECT id FROM public.schema_migrations")
  checks++
  return { rows }
}
pool.connect = async () => {
  assert.fail("verify must only read the migration journal")
}
await assert.rejects(initDatabase(), /Run db:migrate/)
assert.equal(checks, 1)
process.env.DB_MIGRATION_MODE = "unknown"
await assert.rejects(initDatabase(), /Invalid DB_MIGRATION_MODE/)
process.env.DB_MIGRATION_MODE = "verify"
rows = files.map((file) => ({ id: file.slice(0, -4) }))
// The retired album migration can still appear in upgraded databases.
assert.ok(!files.includes("013_album_smartlink.sql"))
rows.push({ id: "013_album_smartlink" })
await Promise.all([initDatabase(), initDatabase()])
assert.equal(checks, 2)
await pool.end()
console.log("Passed: incomplete schema, invalid mode, complete schema, concurrent startup")
