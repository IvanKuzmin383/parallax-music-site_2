import { readdirSync } from "node:fs"
import { join } from "node:path"
import { spawnSync } from "node:child_process"

const tests = readdirSync("lib", { recursive: true })
  .filter((name) => name.endsWith(".test.ts"))
  .sort()
  .map((name) => join("lib", name))

if (!tests.length) throw new Error("Не найдены тесты в lib")
const result = spawnSync(process.execPath, ["--import", "tsx", "--test", ...tests], {
  env: { ...process.env, DATABASE_URL: "", NODE_ENV: "test" },
  stdio: "inherit",
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
