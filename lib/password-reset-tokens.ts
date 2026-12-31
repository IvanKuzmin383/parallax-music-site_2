import crypto from "crypto"
import type { PoolClient } from "pg"
import { execute, queryOne } from "./database"

export interface PasswordResetTokenRecord {
  token: string
  userId: string
  email: string
  expiresAt: string
}

const TOKEN_TTL_MS = 60 * 60 * 1000 // 1 час

export async function createPasswordResetToken(userId: string, email: string): Promise<string> {
  const token = crypto.randomBytes(32).toString("hex")
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS).toISOString()

  await execute(
    "INSERT INTO password_reset_tokens (token, user_id, email, expires_at) VALUES (?, ?, ?, ?)",
    [token, userId, email, expiresAt]
  )

  return token
}

export async function consumePasswordResetToken(
  token: string,
  client: PoolClient
): Promise<{ userId: string; email: string } | null> {
  // Сериализуем также разные ссылки одного пользователя. После ожидания
  // повторно проверяем токен в DELETE до изменения пароля.
  const owner = await queryOne<{ id: string }>(
    `SELECT u.id FROM cabinet_users u JOIN password_reset_tokens t
       ON u.id = t.user_id AND LOWER(u.email) = LOWER(t.email)
     WHERE t.token = ? AND t.expires_at > statement_timestamp() AND NOT u.is_disabled
     FOR UPDATE OF u`, [token], client
  )
  if (!owner) return null
  const row = await queryOne<{ user_id: string; email: string }>(
    `DELETE FROM password_reset_tokens WHERE token = ? AND user_id = ?
       AND expires_at > statement_timestamp() RETURNING user_id, email`,
    [token, owner.id], client
  )
  if (!row) return null
  return { userId: row.user_id, email: row.email }
}

export async function deleteExpiredTokens(): Promise<void> {
  await execute("DELETE FROM password_reset_tokens WHERE expires_at <= NOW()")
}
