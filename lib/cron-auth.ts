/** Старые задачи очистки используют параметр URL. Для новых запусков передавать только Bearer. */
export function verifyCronSecret(request: Request, legacyCleanup = false): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return false
  const auth = request.headers.get("authorization")
  if (auth !== null) return auth.startsWith("Bearer ") && auth.slice(7).trim() === secret
  return legacyCleanup && new URL(request.url).searchParams.get("secret") === secret
}
