import crypto from "crypto"
import type { PoolClient } from "pg"
import fs from "fs/promises"
import path from "path"
import { getKycBasePath } from "./kyc-storage"
import { execute, query, queryOne, withTransaction, clientExecute } from "@/lib/database"
import { getCabinetUserById, type CabinetUser } from "@/lib/cabinet-users"
import { tryCreateCabinetNotification } from "@/lib/cabinet-notifications"
import { escapeHtml } from "@/lib/telegram"
import { notifyStaffInBackground } from "@/lib/form-notifications"

export const KYC_STATUSES = ["unverified", "pending", "verified", "rejected"] as const
export type KycStatus = (typeof KYC_STATUSES)[number]

export const KYC_APPLICATION_STATUSES = ["pending", "approved", "rejected", "expired"] as const
export type KycApplicationStatus = (typeof KYC_APPLICATION_STATUSES)[number]

export const KYC_ALLOWED_MIME = new Set(["image/jpeg", "image/png", "application/pdf"])
export const KYC_MAX_DOCUMENT_BYTES = 10 * 1024 * 1024

export type CabinetKycApplication = {
  id: string
  userId: string
  status: KycApplicationStatus
  lastName: string
  firstName: string
  patronymic: string | null
  phone: string | null
  passportSeries: string | null
  passportNumber: string | null
  passportMasked: string | null
  birthDate: string
  documentStorageKey: string | null
  documentMime: string | null
  documentSize: number | null
  documentSha256: string | null
  consentKycAt: string
  submittedAt: string
  reviewedAt: string | null
  reviewedByAdmin: string | null
  rejectionReason: string | null
  documentDeletedAt: string | null
  createdAt: string
  updatedAt: string
}

type KycApplicationRow = {
  id: string
  user_id: string
  status: string
  last_name: string
  first_name: string
  patronymic: string | null
  phone: string | null
  passport_series: string | null
  passport_number: string | null
  passport_masked: string | null
  birth_date: string
  document_storage_key: string | null
  document_mime: string | null
  document_size: number | null
  document_sha256: string | null
  consent_kyc_at: string
  submitted_at: string
  reviewed_at: string | null
  reviewed_by_admin: string | null
  rejection_reason: string | null
  document_deleted_at: string | null
  created_at: string
  updated_at: string
}

function asKycStatus(value: string | null | undefined): KycStatus {
  if (value === "pending" || value === "verified" || value === "rejected") return value
  return "unverified"
}

function asApplicationStatus(value: string): KycApplicationStatus {
  if (value === "approved" || value === "rejected" || value === "expired") return value
  return "pending"
}

const APPLICATION_COLUMNS = `
  id, user_id, status, last_name, first_name, patronymic, phone,
  passport_series, passport_number, passport_masked, to_char(birth_date, 'YYYY-MM-DD') AS birth_date,
  document_storage_key, document_mime, document_size, document_sha256, consent_kyc_at, submitted_at,
  reviewed_at, reviewed_by_admin, rejection_reason, document_deleted_at, created_at, updated_at`

function rowToApplication(row: KycApplicationRow): CabinetKycApplication {
  return {
    id: row.id,
    userId: row.user_id,
    status: asApplicationStatus(row.status),
    lastName: row.last_name,
    firstName: row.first_name,
    patronymic: row.patronymic,
    phone: row.phone,
    passportSeries: row.passport_series,
    passportNumber: row.passport_number,
    passportMasked: row.passport_masked,
    birthDate: row.birth_date,
    documentStorageKey: row.document_storage_key,
    documentMime: row.document_mime,
    documentSize: row.document_size,
    documentSha256: row.document_sha256,
    consentKycAt: row.consent_kyc_at,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    reviewedByAdmin: row.reviewed_by_admin,
    rejectionReason: row.rejection_reason,
    documentDeletedAt: row.document_deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function getCabinetUserKycStatus(user: CabinetUser | null | undefined): KycStatus {
  return asKycStatus(user?.kycStatus)
}

export function isCabinetKycVerified(user: CabinetUser | null | undefined): boolean {
  return getCabinetUserKycStatus(user) === "verified"
}

export function maskPassport(series: string, number: string): string {
  const s = series.replace(/\D/g, "")
  const n = number.replace(/\D/g, "")
  const tail = n.slice(-2)
  return `**** ****${tail || "**"} (${s.length}+${n.length})`
}

export function normalizePassportSeries(raw: string): string | null {
  const digits = raw.replace(/\D/g, "")
  return digits.length === 4 ? digits : null
}

export function normalizePassportNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, "")
  return digits.length === 6 ? digits : null
}

export function parsePassportCombined(raw: string): { series: string; number: string } | null {
  const digits = raw.replace(/\D/g, "")
  if (digits.length !== 10) return null
  return { series: digits.slice(0, 4), number: digits.slice(4) }
}

export function isValidBirthDateIso(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(d.getTime())) return false
  const iso = d.toISOString().slice(0, 10)
  if (iso !== value) return false
  const now = new Date()
  const min = new Date(Date.UTC(now.getUTCFullYear() - 120, 0, 1))
  const max = new Date(Date.UTC(now.getUTCFullYear() - 14, now.getUTCMonth(), now.getUTCDate()))
  return d >= min && d <= max
}

export function detectKycDocumentMime(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg"
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png"
  }
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  ) {
    return "application/pdf"
  }
  return null
}

export async function resolveKycDocumentAbsolutePath(storageKey: string): Promise<string> {
  const base = await getKycBasePath()
  const safeKey = storageKey.replace(/\\/g, "/")
  if (!/^[^/]+\/[^/]+\/document\.bin$/.test(safeKey) || safeKey.split("/").includes(".") ||
      safeKey.includes("..") || path.isAbsolute(safeKey)) {
    throw new Error("Invalid KYC storage key")
  }
  const absolute = path.join(base, ...safeKey.split("/"))
  const normalizedBase = path.resolve(base)
  const normalizedAbs = path.resolve(absolute)
  if (!normalizedAbs.startsWith(normalizedBase + path.sep) && normalizedAbs !== normalizedBase) {
    throw new Error("Invalid KYC storage path")
  }
  return normalizedAbs
}

async function writeKycDocumentFile(storageKey: string, buffer: Buffer): Promise<void> {
  const filePath = await resolveKycDocumentAbsolutePath(storageKey)
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 })
  await getKycBasePath(true)
  await fs.writeFile(filePath, buffer, { mode: 0o600, flag: "wx" })
  await getKycBasePath(true)
}

export async function deleteKycDocumentFile(storageKey: string): Promise<boolean> {
  try {
    const absolute = await resolveKycDocumentAbsolutePath(storageKey)
    const dir = path.dirname(absolute)
    if (!(await fs.lstat(path.dirname(dir))).isDirectory()) return false
    const before = await fs.lstat(dir, { bigint: true })
    if (!before.isDirectory()) return false
    try {
      await fs.unlink(absolute)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
      const entry = await fs.lstat(absolute).catch((check: NodeJS.ErrnoException) => {
        if (check.code !== "ENOENT") throw check
        return null
      })
      if (entry) return false
    }
    // ENOENT допустим после прошлого unlink и сбоя БД, пока на месте
    // именно каталог этой заявки. Одного существования корня недостаточно.
    await getKycBasePath(true)
    const after = await fs.lstat(dir, { bigint: true })
    return after.isDirectory() && before.dev === after.dev && before.ino === after.ino
  } catch {
    console.error("[cabinet-kyc] document cleanup deferred")
    return false
  }
}

// Сохраняем пустую папку до подтверждения записи в БД для безопасного повтора.
async function removeEmptyKycDirectories(storageKey: string) {
  try {
    const dir = path.dirname(await resolveKycDocumentAbsolutePath(storageKey))
    await fs.rmdir(dir)
    await fs.rmdir(path.dirname(dir))
  } catch {
    // В родительской папке могут оставаться другие заявки.
  }
}

export async function getKycApplicationById(id: string): Promise<CabinetKycApplication | null> {
  const row = await queryOne<KycApplicationRow>(
    `SELECT ${APPLICATION_COLUMNS} FROM cabinet_kyc_applications WHERE id = ?`,
    [id]
  )
  return row ? rowToApplication(row) : null
}

export async function getPendingKycApplicationForUser(
  userId: string
): Promise<CabinetKycApplication | null> {
  const row = await queryOne<KycApplicationRow>(
    `
    SELECT ${APPLICATION_COLUMNS} FROM cabinet_kyc_applications
    WHERE user_id = ? AND status = 'pending'
    ORDER BY submitted_at DESC
    LIMIT 1
    `,
    [userId]
  )
  return row ? rowToApplication(row) : null
}

export async function getLatestKycApplicationForUser(
  userId: string
): Promise<CabinetKycApplication | null> {
  const row = await queryOne<KycApplicationRow>(
    `
    SELECT ${APPLICATION_COLUMNS} FROM cabinet_kyc_applications
    WHERE user_id = ?
    ORDER BY submitted_at DESC
    LIMIT 1
    `,
    [userId]
  )
  return row ? rowToApplication(row) : null
}

export async function listKycApplications(options?: {
  status?: KycApplicationStatus | "all"
  limit?: number
}): Promise<CabinetKycApplication[]> {
  const limit = Math.min(Math.max(options?.limit ?? 100, 1), 500)
  const status = options?.status && options.status !== "all" ? options.status : null
  const rows = status
    ? await query<KycApplicationRow>(
        `
        SELECT ${APPLICATION_COLUMNS} FROM cabinet_kyc_applications
        WHERE status = ?
        ORDER BY submitted_at DESC
        LIMIT ?
        `,
        [status, limit]
      )
    : await query<KycApplicationRow>(
        `
        SELECT ${APPLICATION_COLUMNS} FROM cabinet_kyc_applications
        ORDER BY submitted_at DESC
        LIMIT ?
        `,
        [limit]
      )
  return rows.map(rowToApplication)
}

export function toPublicKycApplication(app: CabinetKycApplication) {
  return {
    id: app.id,
    status: app.status,
    lastName: app.lastName,
    firstName: app.firstName,
    patronymic: app.patronymic,
    phone: app.phone,
    passportMasked: app.passportMasked,
    birthDate: app.birthDate,
    submittedAt: app.submittedAt,
    reviewedAt: app.reviewedAt,
    rejectionReason: app.rejectionReason,
    documentDeletedAt: app.documentDeletedAt,
    hasDocument: app.status === "pending" && Boolean(app.documentStorageKey && !app.documentDeletedAt),
  }
}

export function toAdminKycApplication(app: CabinetKycApplication) {
  return {
    ...toPublicKycApplication(app),
    documentCleanupPending: app.status !== "pending" && Boolean(app.documentStorageKey && !app.documentDeletedAt),
    passportSeries: app.status === "pending" ? app.passportSeries : null,
    passportNumber: app.status === "pending" ? app.passportNumber : null,
    documentMime: app.documentMime,
    documentSize: app.documentSize,
    reviewedByAdmin: app.reviewedByAdmin,
  }
}

export async function submitKycApplication(params: {
  user: CabinetUser
  lastName: string
  firstName: string
  patronymic?: string | null
  phone?: string | null
  passportSeries: string
  passportNumber: string
  birthDate: string
  documentBuffer: Buffer
}): Promise<{ ok: true; application: CabinetKycApplication } | { ok: false; error: string; status: number }> {
  const status = getCabinetUserKycStatus(params.user)
  if (status === "verified") {
    return { ok: false, status: 409, error: "Аккаунт уже верифицирован" }
  }
  if (status === "pending") {
    return { ok: false, status: 409, error: "Заявка уже на проверке" }
  }

  const pending = await getPendingKycApplicationForUser(params.user.id)
  if (pending) {
    return { ok: false, status: 409, error: "Заявка уже на проверке" }
  }

  if (!isValidBirthDateIso(params.birthDate)) {
    return { ok: false, status: 400, error: "Укажите корректную дату рождения" }
  }

  const series = normalizePassportSeries(params.passportSeries)
  const number = normalizePassportNumber(params.passportNumber)
  if (!series || !number) {
    return { ok: false, status: 400, error: "Номер документа: серия 4 цифры и номер 6 цифр" }
  }

  if (params.documentBuffer.length === 0) {
    return { ok: false, status: 400, error: "Прикрепите скан документа" }
  }
  if (params.documentBuffer.length > KYC_MAX_DOCUMENT_BYTES) {
    return { ok: false, status: 400, error: "Файл слишком большой (максимум 10 МБ)" }
  }

  const mime = detectKycDocumentMime(params.documentBuffer)
  if (!mime || !KYC_ALLOWED_MIME.has(mime)) {
    return { ok: false, status: 400, error: "Допустимы только JPG, PNG или PDF" }
  }

  const lastName = params.lastName.trim()
  const firstName = params.firstName.trim()
  const patronymic = params.patronymic?.trim() || null
  const phone = params.phone?.trim() || null
  if (lastName.length < 1 || firstName.length < 1) {
    return { ok: false, status: 400, error: "Укажите фамилию и имя" }
  }

  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const masked = maskPassport(series, number)

  const storageKey = path.posix.join(params.user.id, id, "document.bin")
  const sha256 = crypto.createHash("sha256").update(params.documentBuffer).digest("hex")
  try {
    await getKycBasePath()
    // При сбое записи или откате транзакции ключ останется у фоновой очистки.
    await execute(
      "INSERT INTO cabinet_kyc_document_cleanup (storage_key, retry_at) VALUES (?, NOW() + INTERVAL '1 hour')",
      [storageKey]
    )
    const submitted = await withTransaction(async (client) => {
      const reserved = await clientExecute(client, "DELETE FROM cabinet_kyc_document_cleanup WHERE storage_key = ?", [storageKey])
      if (!reserved) throw new Error("KYC upload reservation missing")
      // Две вкладки могут одновременно пройти предварительную проверку.
      const owner = await queryOne<{ kyc_status: string }>(
        "SELECT kyc_status FROM cabinet_users WHERE id = ? FOR UPDATE", [params.user.id], client
      )
      if (!owner || owner.kyc_status !== status) return false
      await writeKycDocumentFile(storageKey, params.documentBuffer)
      const inserted = await clientExecute(
        client,
        `
        INSERT INTO cabinet_kyc_applications (
          id, user_id, status,
          last_name, first_name, patronymic, phone,
          passport_series, passport_number, passport_masked, birth_date,
          document_storage_key, document_mime, document_size, document_sha256,
          consent_kyc_at, submitted_at, created_at, updated_at
        ) VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          id,
          params.user.id,
          lastName,
          firstName,
          patronymic,
          phone,
          series,
          number,
          masked,
          params.birthDate,
          storageKey,
          mime,
          params.documentBuffer.length,
          sha256,
          now,
          now,
          now,
          now,
        ]
      )
      if (inserted !== 1) throw new Error("KYC application was not created")
      const updated = await clientExecute(
        client,
        `
        UPDATE cabinet_users
        SET kyc_status = 'pending',
            kyc_rejected_at = NULL,
            kyc_rejection_reason = NULL,
            last_name = ?,
            first_name = ?,
            patronymic = COALESCE(?, patronymic),
            phone = COALESCE(?, phone)
        WHERE id = ?
        `,
        [lastName, firstName, patronymic, phone, params.user.id]
      )
      if (updated !== 1) throw new Error("KYC profile was not updated")
      return true
    })
    if (!submitted) return { ok: false, status: 409, error: "Статус верификации изменился. Обновите страницу." }
  } catch {
    console.error("[cabinet-kyc] submit failed")
    return { ok: false, status: 500, error: "Не удалось создать заявку" }
  }

  const application = await getKycApplicationById(id)
  if (!application) {
    return { ok: false, status: 500, error: "Не удалось создать заявку" }
  }

  await notifyStaffInBackground({
    telegramMessage: [
      "<b>Новая заявка на верификацию (KYC)</b>",
      "",
      `<b>Email:</b> ${escapeHtml(params.user.email)}`,
      `<b>ФИО:</b> ${escapeHtml([lastName, firstName, patronymic].filter(Boolean).join(" "))}`,
      `<b>ID заявки:</b> ${escapeHtml(id)}`,
      "",
      "#kyc #верификация",
    ].join("\n"),
    emailSubject: `[Parallax] KYC заявка: ${params.user.email}`,
    logContext: "cabinet-kyc/submit",
  })

  return { ok: true, application }
}

async function writeKycAudit(params: {
  applicationId: string
  adminLabel: string
  action: string
}, client?: PoolClient): Promise<void> {
  const saved = await queryOne<{ id: string }>(
    `
    INSERT INTO cabinet_kyc_audit_log (id, application_id, admin_label, action, created_at)
    VALUES (?, ?, ?, ?, NOW()) RETURNING id
    `,
    [crypto.randomUUID(), params.applicationId, params.adminLabel, params.action], client
  )
  if (!saved) throw new Error("KYC audit was not saved")
}

export async function logKycDocumentView(params: {
  applicationId: string
  adminLabel: string
}): Promise<void> {
  await writeKycAudit({
    applicationId: params.applicationId,
    adminLabel: params.adminLabel,
    action: "view_document",
  })
}

async function clearDocumentFieldsAndDelete(id: string, storageKey: string): Promise<"cleaned" | "failed" | "skipped"> {
  const removed = await deleteKycDocumentFile(storageKey)
  const changed = await execute(
    `
    UPDATE cabinet_kyc_applications
    SET document_storage_key = CASE WHEN ? THEN NULL ELSE document_storage_key END,
        document_deleted_at = CASE WHEN ? THEN NOW() ELSE NULL END,
        passport_series = NULL,
        passport_number = NULL,
        updated_at = NOW()
    WHERE id = ? AND document_storage_key = ? AND document_deleted_at IS NULL
      AND status IN ('approved', 'rejected', 'expired')
    `,
    [removed, removed, id, storageKey]
  )
  if (!changed) return "skipped"
  if (removed) await removeEmptyKycDirectories(storageKey)
  return removed ? "cleaned" : "failed"
}

type ReviewParams = { applicationId: string; adminLabel: string }
type ReviewResult = { ok: true; application: CabinetKycApplication } | { ok: false; error: string; status: number }

export async function approveKycApplication(params: ReviewParams): Promise<ReviewResult> {
  return reviewKycApplication(params, null)
}

export async function rejectKycApplication(params: ReviewParams & { reason: string }): Promise<ReviewResult> {
  const reason = params.reason.trim()
  if (reason.length < 3) return { ok: false, status: 400, error: "Укажите причину отклонения" }
  return reviewKycApplication(params, reason)
}

async function reviewKycApplication(params: ReviewParams, rejection: string | null): Promise<ReviewResult> {
  const approved = rejection === null
  const conflict = { ok: false, status: 409, error: "Заявка уже обработана или её статус изменился" } as const
  const result = await withTransaction<ReviewResult>(async client => {
    const owner = await queryOne<{ id: string; kyc_status: string }>(
      `SELECT u.id, u.kyc_status FROM cabinet_users u
       JOIN cabinet_kyc_applications a ON a.user_id = u.id WHERE a.id = ? FOR UPDATE OF u`,
      [params.applicationId], client
    )
    if (!owner) return { ok: false, status: 404, error: "Заявка не найдена" }
    if (owner.kyc_status !== "pending") return conflict

    const row = await queryOne<KycApplicationRow>(
      `UPDATE cabinet_kyc_applications
       SET status = ?, passport_series = NULL, passport_number = NULL, reviewed_at = NOW(),
           reviewed_by_admin = ?, rejection_reason = ?, updated_at = NOW()
       WHERE id = ? AND user_id = ? AND status = 'pending'
       RETURNING ${APPLICATION_COLUMNS}`,
      [approved ? "approved" : "rejected", params.adminLabel, rejection, params.applicationId, owner.id], client
    )
    if (!row) return conflict

    const changed = approved
      ? await clientExecute(client,
          `UPDATE cabinet_users
           SET kyc_status = 'verified', kyc_verified_at = NOW(), kyc_rejected_at = NULL,
               kyc_rejection_reason = NULL, kyc_birth_date = ?::date, last_name = ?, first_name = ?,
               patronymic = COALESCE(?, patronymic), phone = COALESCE(?, phone)
           WHERE id = ? AND kyc_status = 'pending'`,
          [row.birth_date, row.last_name, row.first_name, row.patronymic, row.phone, owner.id])
      : await clientExecute(client,
          `UPDATE cabinet_users SET kyc_status = 'rejected', kyc_rejected_at = NOW(), kyc_rejection_reason = ?
           WHERE id = ? AND kyc_status = 'pending'`,
          [rejection, owner.id])
    if (changed !== 1) throw new Error("KYC profile was not updated")

    await writeKycAudit({ ...params, action: approved ? "approve" : "reject" }, client)
    return { ok: true, application: rowToApplication(row) }
  })
  if (!result.ok) return result

  const app = result.application
  await tryCreateCabinetNotification({
    userId: app.userId,
    type: "kyc_status",
    title: approved ? "Верификация пройдена" : "Верификация отклонена",
    body: rejection ?? "Аккаунт подтверждён. Можно загружать релизы и клипы, а также выводить роялти.",
    href: "/cabinet/settings?tab=profile",
    entityType: "kyc",
    entityId: app.id,
  })
  if (app.documentStorageKey) {
    try {
      await clearDocumentFieldsAndDelete(app.id, app.documentStorageKey)
      return { ok: true, application: await getKycApplicationById(app.id) ?? app }
    } catch {
      // Решение уже зафиксировано. Повторную очистку выполнит фоновое задание.
      console.error("[cabinet-kyc] document cleanup deferred")
    }
  }
  return result
}

/** Удаляет сканы решённых заявок, удалённых кабинетов и незавершённых загрузок. */
export async function cleanupSettledKycDocuments(options?: {
  olderThanHours?: number
}): Promise<{ cleaned: number; failed: number }> {
  const olderThanHours = Math.max(options?.olderThanHours ?? 1, 0)
  const cutoff = new Date(Date.now() - olderThanHours * 60 * 60 * 1000).toISOString()
  const rows = await query<{ id: string; document_storage_key: string }>(
    `
    SELECT id, document_storage_key FROM cabinet_kyc_applications
    WHERE document_storage_key IS NOT NULL
      AND document_deleted_at IS NULL
      AND status IN ('approved', 'rejected', 'expired')
      AND reviewed_at IS NOT NULL
      AND reviewed_at <= ?
    ORDER BY updated_at, id
    LIMIT 200
    `,
    [cutoff]
  )

  let cleaned = 0
  let failed = 0
  for (const row of rows) {
    const outcome = await clearDocumentFieldsAndDelete(row.id, row.document_storage_key)
    if (outcome === "cleaned") cleaned++
    if (outcome === "failed") failed++
  }

  // Резервируем попытку на час. После прерывания процесса ключ снова доступен.
  const jobs = await query<{ storage_key: string }>(`
    UPDATE cabinet_kyc_document_cleanup SET retry_at = NOW() + INTERVAL '1 hour'
    WHERE storage_key IN (
      SELECT job.storage_key FROM cabinet_kyc_document_cleanup job
      WHERE job.retry_at <= NOW()
        AND NOT EXISTS (
          SELECT 1 FROM cabinet_kyc_applications a WHERE a.document_storage_key = job.storage_key
        )
      ORDER BY job.retry_at, job.storage_key
      LIMIT 200 FOR UPDATE SKIP LOCKED
    )
    RETURNING storage_key
  `)
  for (const { storage_key: key } of jobs) {
    if (await deleteKycDocumentFile(key)) {
      const changed = await execute("DELETE FROM cabinet_kyc_document_cleanup WHERE storage_key = ?", [key])
      if (changed) await removeEmptyKycDirectories(key)
      cleaned += changed
    } else {
      failed++
    }
  }
  return { cleaned, failed }
}

/** Если в профиле ещё нет ФИО/телефона - подтянуть из последней KYC-заявки. */
export async function syncUserProfileFromKycIfEmpty(user: CabinetUser): Promise<CabinetUser> {
  const needsName = !user.lastName?.trim() || !user.firstName?.trim()
  const needsPhone = !user.phone?.trim()
  if (!needsName && !needsPhone) return user

  const latest = await getLatestKycApplicationForUser(user.id)
  if (!latest) return user
  if (latest.status !== "pending" && latest.status !== "approved") return user

  const lastName = user.lastName?.trim() || latest.lastName
  const firstName = user.firstName?.trim() || latest.firstName
  const patronymic = user.patronymic?.trim() || latest.patronymic
  const phone = user.phone?.trim() || latest.phone

  await execute(
    `
    UPDATE cabinet_users
    SET last_name = ?,
        first_name = ?,
        patronymic = COALESCE(?, patronymic),
        phone = COALESCE(?, phone)
    WHERE id = ?
    `,
    [lastName, firstName, patronymic, phone, user.id]
  )

  const refreshed = await getCabinetUserById(user.id)
  return refreshed ?? user
}

export async function getKycPublicStateForUser(user: CabinetUser) {
  const latest = await getLatestKycApplicationForUser(user.id)
  return {
    kycStatus: getCabinetUserKycStatus(user),
    kycVerifiedAt: user.kycVerifiedAt ?? null,
    kycRejectedAt: user.kycRejectedAt ?? null,
    kycRejectionReason: user.kycRejectionReason ?? null,
    kycBirthDate: user.kycBirthDate ?? null,
    application: latest ? toPublicKycApplication(latest) : null,
    canSubmit: getCabinetUserKycStatus(user) === "unverified" || getCabinetUserKycStatus(user) === "rejected",
  }
}

export async function assertUserExistsForKyc(userId: string): Promise<CabinetUser | null> {
  return getCabinetUserById(userId)
}
