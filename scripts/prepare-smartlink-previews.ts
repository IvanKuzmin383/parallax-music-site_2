import { closePool } from "../lib/database"
import { checkSmartlinkPreviews } from "../lib/smartlink-preview-maintenance"

async function main() {
  const args = process.argv.slice(2)
  if (args.some(arg => arg !== "--prepare" && !/^--track=[A-Za-z0-9_-]+$/.test(arg))) {
    throw new Error("Usage: prepare-smartlink-previews.ts [--track=ID] [--prepare]")
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required")
  const id = args.find(arg => arg.startsWith("--track="))?.slice(8)
  const report = await checkSmartlinkPreviews(args.includes("--prepare"), id)
  console.log(JSON.stringify(report))
  if (report.missing.length) process.exitCode = 2
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Ошибка проверки MP3")
  process.exitCode = 1
}).finally(closePool)
