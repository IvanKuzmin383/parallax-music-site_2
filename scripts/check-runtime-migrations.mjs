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
pool.connect = async () => assert.fail("Rollback startup must not start transactions")
await assert.rejects(initDatabase(), /pre-upgrade snapshot/)
delete process.env.DB_MIGRATION_MODE
await assert.rejects(initDatabase(), /requires DB_MIGRATION_MODE=verify/)
process.env.DB_MIGRATION_MODE = "apply"
await assert.rejects(initDatabase(), /requires DB_MIGRATION_MODE=verify/)
assert.equal(checks, 1)
process.env.DB_MIGRATION_MODE = "verify"
rows.push({ id: "013_has_explicit_language" })
await assert.rejects(initDatabase(), /pre-upgrade snapshot/)
rows = files.map(file => ({ id: file.slice(0, -4) }))
rows.push({ id: "084_tbank_payment_reviews" })
await assert.rejects(initDatabase(), /pre-upgrade snapshot/)
rows.pop()
await Promise.all([initDatabase(), initDatabase()])
assert.equal(checks, 4)
await pool.end()
console.log("Passed: rollback mode, missing/replaced/extra migrations, concurrent read-only startup")
