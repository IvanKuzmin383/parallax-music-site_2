import crypto from "crypto"
import type { PoolClient } from "pg"
import { clientExecute, execute, queryOne, withTransaction } from "@/lib/database"
import { lockCabinetRegistration } from "./cabinet-registration-lock"

export const EMAIL_VERIFICATION_TTL_MS = 20 * 60 * 1000
export const EMAIL_VERIFICATION_CODE_LENGTH = 6
export const EMAIL_VERIFICATION_MAX_ATTEMPTS = 5
/** Минимум между повторными отправками на один email. */
export const EMAIL_VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000
/** Сколько писем на один email за час. */
export const EMAIL_VERIFICATION_MAX_SENDS_PER_HOUR = 5

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function hashCode(email: string, code: string): string {
  const pepper =
    process.env.CABINET_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    "parallax-email-verify-dev"
  return crypto.createHash("sha256").update(`${normalizeEmail(email)}:${code}:${pepper}`).digest("hex")
}

function generateCode(): string {
  const max = 10 ** EMAIL_VERIFICATION_CODE_LENGTH
  const n = crypto.randomInt(0, max)
  return String(n).padStart(EMAIL_VERIFICATION_CODE_LENGTH, "0")
}

type CodeRow = {
  id: string
  code_hash: string
  attempts: number
  expired: boolean
}

export async function deleteExpiredEmailVerificationCodes(): Promise<void> {
  await execute("DELETE FROM email_verification_codes WHERE expires_at <= statement_timestamp()")
  await execute("DELETE FROM email_verification_sends WHERE created_at <= statement_timestamp() - INTERVAL '1 hour'")
}

async function getSendWindow(email: string, client?: PoolClient) {
  const row = await queryOne<{ n: number; age_ms: number | null; retry_sec: number | null }>(
    `SELECT COUNT(*)::int AS n,
       FLOOR(EXTRACT(EPOCH FROM statement_timestamp() - MAX(created_at)) * 1000)::int AS age_ms,
       CEIL(EXTRACT(EPOCH FROM MIN(created_at) + INTERVAL '1 hour' - statement_timestamp()))::int AS retry_sec
     FROM email_verification_sends
     WHERE email = ? AND created_at > statement_timestamp() - INTERVAL '1 hour'`,
    [normalizeEmail(email)], client
  )
  if (!row) throw new Error("EMAIL_VERIFICATION_LIMIT_UNAVAILABLE")
  return row
}

export async function countEmailVerificationSendsLastHour(email: string): Promise<number> {
  return (await getSendWindow(email)).n
}

export type CreateEmailVerificationResult =
  | { ok: true; code: string; expiresAt: string; ttlMinutes: number }
  | { ok: false; error: "cooldown" | "rate_limited"; retryAfterSec?: number }

/** Создаёт новый код (старые для email удаляет). Возвращает plaintext code для письма. */
export async function createEmailVerificationCode(
  email: string
): Promise<CreateEmailVerificationResult> {
  const normalized = normalizeEmail(email)
  await deleteExpiredEmailVerificationCodes()

  return withTransaction(async client => {
    await lockCabinetRegistration(client, normalized)
    const window = await getSendWindow(normalized, client)
    const cooldown = window.age_ms === null ? 0
      : Math.ceil((EMAIL_VERIFICATION_RESEND_COOLDOWN_MS - window.age_ms) / 1000)
    if (window.n >= EMAIL_VERIFICATION_MAX_SENDS_PER_HOUR) {
      return { ok: false, error: "rate_limited", retryAfterSec: Math.max(cooldown, window.retry_sec ?? 3600) }
    }
    if (cooldown > 0) return { ok: false, error: "cooldown", retryAfterSec: cooldown }

    await clientExecute(client, "DELETE FROM email_verification_codes WHERE email = ?", [normalized])
    const code = generateCode()
    const saved = await queryOne<{ expires_at: string | Date }>(
      `WITH sent AS (
         INSERT INTO email_verification_sends (id, email) VALUES (?, ?) RETURNING *
       )
       INSERT INTO email_verification_codes (id, email, code_hash, attempts, expires_at, created_at)
         SELECT id, email, ?, 0, created_at + ?::int * INTERVAL '1 millisecond', created_at FROM sent
       RETURNING expires_at`,
      [crypto.randomUUID(), normalized, hashCode(normalized, code), EMAIL_VERIFICATION_TTL_MS], client
    )
    if (!saved) throw new Error("EMAIL_VERIFICATION_NOT_CREATED")
    return {
      ok: true,
      code,
      expiresAt: new Date(saved.expires_at).toISOString(),
      ttlMinutes: Math.round(EMAIL_VERIFICATION_TTL_MS / 60000),
    }
  })
}

export type ConsumeEmailVerificationResult =
  | { ok: true }
  | { ok: false; error: "invalid" | "expired" | "too_many_attempts" }

/** Проверяет код и при успехе удаляет запись. */
export async function consumeEmailVerificationCode(
  email: string,
  code: string,
  client?: PoolClient
): Promise<ConsumeEmailVerificationResult> {
  if (!client) return withTransaction(tx => consumeEmailVerificationCode(email, code, tx))
  const normalized = normalizeEmail(email)
  const trimmed = code.replace(/\s+/g, "").trim()
  if (!/^\d{6}$/.test(trimmed)) {
    return { ok: false, error: "invalid" }
  }

  await lockCabinetRegistration(client, normalized)
  const row = await queryOne<CodeRow>(
    `SELECT id, code_hash, attempts, expires_at <= statement_timestamp() AS expired
     FROM email_verification_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
    [normalized], client
  )
  if (!row) return { ok: false, error: "invalid" }

  if (row.expired) {
    await clientExecute(client, "DELETE FROM email_verification_codes WHERE id = ?", [row.id])
    return { ok: false, error: "expired" }
  }

  if (row.attempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS) {
    await clientExecute(client, "DELETE FROM email_verification_codes WHERE id = ?", [row.id])
    return { ok: false, error: "too_many_attempts" }
  }

  const expected = hashCode(normalized, trimmed)
  if (expected !== row.code_hash) {
    const nextAttempts = row.attempts + 1
    if (nextAttempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS) {
      await clientExecute(client, "DELETE FROM email_verification_codes WHERE id = ?", [row.id])
      return { ok: false, error: "too_many_attempts" }
    }
    await clientExecute(client, "UPDATE email_verification_codes SET attempts = ? WHERE id = ?", [
      nextAttempts,
      row.id,
    ])
    return { ok: false, error: "invalid" }
  }

  await clientExecute(client, "DELETE FROM email_verification_codes WHERE email = ?", [normalized])
  return { ok: true }
}
