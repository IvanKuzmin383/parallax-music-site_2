// Дублируем лимит libvips на случай, если instrumentation выполнится до чтения next.config.
if (process.env.NEXT_RUNTIME === "nodejs") {
  process.env.VIPS_CONCURRENCY ??= "1"
  process.env.LIBVIPS_CONCURRENCY ??= "1"
}

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { initDatabase } = await import("@/lib/db")
    await initDatabase()

    const { startNodeRuntimeMetrics } = await import("@/lib/node-runtime-metrics")
    startNodeRuntimeMetrics()
  }
}
