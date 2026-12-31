import { runObserver, testOwnerChannel } from "../lib/monitoring/observer"

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === "--test-telegram") {
    await testOwnerChannel(process.env)
    console.log("[owner-monitor] Telegram принял тестовое сообщение.")
    return
  }
  if (args.some(arg => arg !== "--dry-run")) throw new Error("usage")
  const dryRun = args.includes("--dry-run")
  const result = await runObserver(process.env, dryRun)
  if (dryRun || result.sent || !result.available) console.log(JSON.stringify(result))
  if (!result.available || (dryRun && result.signals.length)) process.exitCode = 1
}

main().catch(() => {
  // Исключения fetch и ошибки конфигурации могут содержать адрес бота и секреты.
  console.error("[owner-monitor] Проверьте конфигурацию, файл состояния и доступ к Telegram.")
  process.exitCode = 2
})
