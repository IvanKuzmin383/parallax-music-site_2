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
let transactions = 0
const statements = []
pool.connect = async () => {
  transactions++
  return {
    async query(sql) {
      statements.push(sql.split(" ")[0])
      return { rows: sql.includes("legal_document_versions") ? [{ id: "test" }] : [] }
    },
    release() {},
  }
}
await assert.rejects(initDatabase(), /Run db:migrate/)
assert.equal(transactions, 0)
process.env.DB_MIGRATION_MODE = "unknown"
await assert.rejects(initDatabase(), /Invalid DB_MIGRATION_MODE/)
process.env.DB_MIGRATION_MODE = "verify"
rows = files.map((file) => ({ id: file.slice(0, -4) }))
await Promise.all([initDatabase(), initDatabase()])
assert.equal(checks, 2)
assert.equal(transactions, 1)
assert.deepEqual(statements, ["BEGIN", "SELECT", "SELECT", "COMMIT"])
await pool.end()
console.log("Passed: incomplete schema, invalid mode, complete schema, concurrent startup")
