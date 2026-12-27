import { matchTotpStep } from "./cabinet-totp"
import { clientExecute, clientQuery, withTransaction } from "./database"

export type AdminTotpResult = "ok" | "invalid" | "limited" | "unavailable"

/** Вызывается только после проверки пароля. Общий для всех процессов лимит второго фактора. */
export async function consumeAdminTotp(code: string): Promise<AdminTotpResult> {
  const secret = process.env.ADMIN_TOTP_SECRET?.trim().toUpperCase()
  if (!secret || !/^[A-Z2-7]{32}$/.test(secret)) return "unavailable"

  return withTransaction(async (client) => {
    // Блокировка сохраняется до фиксации результата. Один интервал принимается один раз.
    const [state] = await clientQuery<{ last_step: string; attempts: number; expired: boolean }>(
      client,
      `SELECT last_step, attempts, window_started_at <= NOW() - INTERVAL '1 minute' AS expired
       FROM admin_totp_state WHERE singleton FOR UPDATE`
    )
    if (!state) return "unavailable"
    if (!state.expired && state.attempts >= 5) return "limited"

    const step = matchTotpStep(secret, code)
    if (step === null || step <= Number(state.last_step)) {
      await clientExecute(
        client,
        `UPDATE admin_totp_state
         SET attempts = ?, window_started_at = CASE WHEN ? THEN NOW() ELSE window_started_at END
         WHERE singleton`,
        [state.expired ? 1 : state.attempts + 1, state.expired]
      )
      return "invalid"
    }

    await clientExecute(
      client,
      "UPDATE admin_totp_state SET last_step = ?, attempts = 0, window_started_at = NOW() WHERE singleton",
      [step]
    )
    return "ok"
  })
}
