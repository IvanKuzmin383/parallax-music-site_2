import crypto from "crypto"
import type { PoolClient } from "pg"
import bcrypt from "bcryptjs"
import type { CounterpartyType, ProfilePatchInput } from "@/lib/cabinet-counterparty"
import { query, queryOne, execute, withTransaction, clientExecute } from "./database"

export type { CounterpartyType }

export interface CabinetUser {
  id: string
  email: string
  passwordHash: string
  isDisabled?: boolean
  createdAt: string
  artistName?: string
  telegram?: string
  /** Username / ссылка ВКонтакте */
  vk?: string
  /** Контакт в мессенджере Макс */
  maxContact?: string
  lastName?: string
  firstName?: string
  patronymic?: string
  phone?: string
  registrationAddress?: string
  bankAccountNumber?: string
  bankBic?: string
  bankName?: string
  bankCorrespondentAccount?: string
  counterpartyType?: CounterpartyType
  companyFullName?: string
  companyShortName?: string
  inn?: string
  kpp?: string
  ogrn?: string
  ogrnip?: string
  legalAddress?: string
  postalAddress?: string
  ipFullName?: string
  signatoryFullName?: string
  signatoryPosition?: string
  signatoryAuthorityBasis?: string
  documentsEmail?: string
  vatPayer?: boolean
  taxSystem?: string
  edoRequired?: boolean
  edoIdentifier?: string
  subscriptionName?: string
  primaryArtistSlotId?: string
  subscriptionExpiresAt?: string
  subscriptionTrackLimit?: number
  purchasedTracksBalance?: number
  streamingBalance?: number
  /** Баланс кабинета (для оплаты услуг), отдельно от роялти. */
  walletBalance?: number
  /** Legacy ЮKassa: payment_method_id для рекуррентов */
  yookassaPaymentMethodId?: string
  /** Т‑Банк: RebillId для рекуррентных списаний */
  tbankRebillId?: string
  autopayEnabled?: boolean
  autopayPlanId?: string
  autopayPeriod?: "month" | "year"
  autopayPeriodsCount?: number
  autopayNextChargeAt?: string
  autopayLastReminderSentAt?: string
  /** TOTP включён и подтверждён. */
  totpEnabled?: boolean
  /** Секрет подтверждённой 2FA (не отдавать на клиент). */
  totpSecret?: string | null
  /** Секрет в процессе настройки. */
  totpPendingSecret?: string | null
  /** Код партнёрской ссылки (?ref=). */
  referralCode?: string | null
  /** Кто пригласил (user id). */
  referredByUserId?: string | null
  /** Статус KYC-верификации. */
  kycStatus?: "unverified" | "pending" | "verified" | "rejected"
  kycVerifiedAt?: string | null
  kycRejectedAt?: string | null
  kycRejectionReason?: string | null
  kycBirthDate?: string | null
}

interface CabinetUserRow {
  id: string
  email: string
  password_hash: string
  is_disabled: boolean | null
  created_at: string
  artist_name: string | null
  telegram: string | null
  vk?: string | null
  max_contact?: string | null
  last_name: string | null
  first_name: string | null
  patronymic: string | null
  phone: string | null
  registration_address: string | null
  bank_account_number: string | null
  bank_bic: string | null
  bank_name: string | null
  bank_correspondent_account: string | null
  counterparty_type: string | null
  company_full_name: string | null
  company_short_name: string | null
  inn: string | null
  kpp: string | null
  ogrn: string | null
  ogrnip: string | null
  legal_address: string | null
  postal_address: string | null
  ip_full_name: string | null
  signatory_full_name: string | null
  signatory_position: string | null
  signatory_authority_basis: string | null
  documents_email: string | null
  vat_payer: boolean | null
  tax_system: string | null
  edo_required: boolean | null
  edo_identifier: string | null
  subscription_name: string | null
  primary_artist_slot_id: string | null
  subscription_expires_at: string | null
  subscription_track_limit: number | null
  purchased_tracks_balance: number | null
  streaming_balance: number | null
  wallet_balance?: number | null
  yookassa_payment_method_id: string | null
  tbank_rebill_id: string | null
  autopay_enabled: boolean | null
  autopay_plan_id: string | null
  autopay_period: string | null
  autopay_periods_count: number | null
  autopay_next_charge_at: string | null
  autopay_last_reminder_sent_at: string | null
  totp_enabled?: boolean | null
  totp_secret?: string | null
  totp_pending_secret?: string | null
  referral_code?: string | null
  referred_by_user_id?: string | null
  kyc_status?: string | null
  kyc_verified_at?: string | null
  kyc_rejected_at?: string | null
  kyc_rejection_reason?: string | null
  kyc_birth_date_iso: string | null
}

// DATE является календарным днём. Не переводим локальную полночь драйвера в UTC.
const USER_COLUMNS = "*, to_char(kyc_birth_date, 'YYYY-MM-DD') AS kyc_birth_date_iso"

interface CabinetUserDeletionRow {
  deleted_at: string
}

function cabinetUserRowIsDisabled(row: Pick<CabinetUserRow, "is_disabled"> | undefined): boolean {
  return row?.is_disabled === true
}

function rowToUser(row: CabinetUserRow): CabinetUser {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    isDisabled: cabinetUserRowIsDisabled(row),
    createdAt: row.created_at,
    artistName: row.artist_name ?? undefined,
    telegram: row.telegram ?? undefined,
    vk: row.vk ?? undefined,
    maxContact: row.max_contact ?? undefined,
    lastName: row.last_name ?? undefined,
    firstName: row.first_name ?? undefined,
    patronymic: row.patronymic ?? undefined,
    phone: row.phone ?? undefined,
    registrationAddress: row.registration_address ?? undefined,
    bankAccountNumber: row.bank_account_number ?? undefined,
    bankBic: row.bank_bic ?? undefined,
    bankName: row.bank_name ?? undefined,
    bankCorrespondentAccount: row.bank_correspondent_account ?? undefined,
    counterpartyType:
      row.counterparty_type === "sole_proprietor" ||
      row.counterparty_type === "legal_entity" ||
      row.counterparty_type === "individual"
        ? row.counterparty_type
        : "individual",
    companyFullName: row.company_full_name ?? undefined,
    companyShortName: row.company_short_name ?? undefined,
    inn: row.inn ?? undefined,
    kpp: row.kpp ?? undefined,
    ogrn: row.ogrn ?? undefined,
    ogrnip: row.ogrnip ?? undefined,
    legalAddress: row.legal_address ?? undefined,
    postalAddress: row.postal_address ?? undefined,
    ipFullName: row.ip_full_name ?? undefined,
    signatoryFullName: row.signatory_full_name ?? undefined,
    signatoryPosition: row.signatory_position ?? undefined,
    signatoryAuthorityBasis: row.signatory_authority_basis ?? undefined,
    documentsEmail: row.documents_email ?? undefined,
    vatPayer: row.vat_payer === true ? true : row.vat_payer === false ? false : undefined,
    taxSystem: row.tax_system ?? undefined,
    edoRequired: row.edo_required === true,
    edoIdentifier: row.edo_identifier ?? undefined,
    subscriptionName: row.subscription_name ?? undefined,
    primaryArtistSlotId: row.primary_artist_slot_id ?? undefined,
    subscriptionExpiresAt: row.subscription_expires_at ?? undefined,
    subscriptionTrackLimit: row.subscription_track_limit ?? undefined,
    purchasedTracksBalance: row.purchased_tracks_balance ?? undefined,
    streamingBalance: row.streaming_balance ?? undefined,
    walletBalance: row.wallet_balance ?? undefined,
    yookassaPaymentMethodId: row.yookassa_payment_method_id ?? undefined,
    tbankRebillId: row.tbank_rebill_id ?? undefined,
    autopayEnabled: row.autopay_enabled === true ? true : row.autopay_enabled === false ? false : undefined,
    autopayPlanId: row.autopay_plan_id ?? undefined,
    autopayPeriod:
      row.autopay_period === "month" || row.autopay_period === "year" ? row.autopay_period : undefined,
    autopayPeriodsCount: row.autopay_periods_count ?? undefined,
    autopayNextChargeAt: row.autopay_next_charge_at ?? undefined,
    autopayLastReminderSentAt: row.autopay_last_reminder_sent_at ?? undefined,
    totpEnabled: row.totp_enabled === true,
    totpSecret: row.totp_secret ?? null,
    totpPendingSecret: row.totp_pending_secret ?? null,
    referralCode: row.referral_code ?? null,
    referredByUserId: row.referred_by_user_id ?? null,
    kycStatus:
      row.kyc_status === "pending" ||
      row.kyc_status === "verified" ||
      row.kyc_status === "rejected"
        ? row.kyc_status
        : "unverified",
    kycVerifiedAt: row.kyc_verified_at ?? null,
    kycRejectedAt: row.kyc_rejected_at ?? null,
    kycRejectionReason: row.kyc_rejection_reason ?? null,
    kycBirthDate: row.kyc_birth_date_iso ?? null,
  }
}

export async function setCabinetUserTotpPending(
  userId: string,
  pendingSecret: string | null
): Promise<void> {
  await execute(`UPDATE cabinet_users SET totp_pending_secret = ? WHERE id = ?`, [
    pendingSecret,
    userId,
  ])
}

export async function enableCabinetUserTotp(userId: string, secret: string): Promise<void> {
  await execute(
    `
    UPDATE cabinet_users
    SET totp_secret = ?, totp_pending_secret = NULL, totp_enabled = TRUE
    WHERE id = ?
    `,
    [secret, userId]
  )
}

export async function disableCabinetUserTotp(userId: string): Promise<void> {
  await execute(
    `
    UPDATE cabinet_users
    SET totp_secret = NULL, totp_pending_secret = NULL, totp_enabled = FALSE
    WHERE id = ?
    `,
    [userId]
  )
}

export async function getAllCabinetUsers(): Promise<CabinetUser[]> {
  const rows = await query<CabinetUserRow>(`SELECT ${USER_COLUMNS} FROM cabinet_users`)
  return rows.map(rowToUser)
}

/** Пользователи с включённым автопродлением и привязкой T-Bank RebillId */
export async function listCabinetUsersWithActiveAutopay(): Promise<CabinetUser[]> {
  const rows = await query<CabinetUserRow>(
    `SELECT ${USER_COLUMNS} FROM cabinet_users
     WHERE autopay_enabled = true
       AND is_disabled = false
       AND tbank_rebill_id IS NOT NULL
       AND TRIM(tbank_rebill_id) <> ''
       AND autopay_next_charge_at IS NOT NULL
       AND LOWER(subscription_name) = autopay_plan_id
       AND autopay_period IS NOT NULL
       AND autopay_periods_count IS NOT NULL`
  )
  return rows.map(rowToUser)
}

export async function getCabinetUserByEmail(
  email: string,
  options?: { includeDisabled?: boolean; lockIn?: PoolClient }
): Promise<CabinetUser | null> {
  const row = await queryOne<CabinetUserRow>(
    `SELECT ${USER_COLUMNS} FROM cabinet_users WHERE LOWER(email) = LOWER(?)` + (options?.lockIn ? " FOR UPDATE" : ""),
    [email], options?.lockIn
  )
  if (!options?.includeDisabled && cabinetUserRowIsDisabled(row)) {
    return null
  }
  return row ? rowToUser(row) : null
}

export async function getCabinetUserById(id: string): Promise<CabinetUser | null> {
  const row = await queryOne<CabinetUserRow>(`SELECT ${USER_COLUMNS} FROM cabinet_users WHERE id = ?`, [id])
  return row ? rowToUser(row) : null
}

export async function getLastCabinetUserDeletionAt(email: string, client?: PoolClient): Promise<string | null> {
  const row = await queryOne<CabinetUserDeletionRow>(
    `SELECT deleted_at
     FROM cabinet_user_deletions
     WHERE LOWER(email) = LOWER(?)
     ORDER BY deleted_at DESC
     LIMIT 1`,
    [email], client
  )
  return row?.deleted_at ?? null
}

export async function createCabinetUser(params: {
  email: string
  password: string
  artistName?: string
  telegram?: string
}, client?: PoolClient): Promise<CabinetUser> {
  const existing = await getCabinetUserByEmail(params.email, { includeDisabled: true, lockIn: client })
  if (existing) {
    throw new Error("Cabinet user with this email already exists")
  }

  const passwordHash = await bcrypt.hash(params.password, 10)
  const user: CabinetUser = {
    id: crypto.randomUUID(),
    email: params.email,
    passwordHash,
    createdAt: new Date().toISOString(),
    artistName: params.artistName?.trim() || undefined,
    telegram: params.telegram?.trim() || undefined,
    counterpartyType: "individual",
  }

  const write = client ? clientExecute.bind(null, client) : execute
  await write(
    `
    INSERT INTO cabinet_users (
      id, email, password_hash, is_disabled, created_at, artist_name, telegram,
      counterparty_type,
      subscription_name, subscription_expires_at, subscription_track_limit, purchased_tracks_balance, streaming_balance
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    [
      user.id,
      user.email,
      user.passwordHash,
      false,
      user.createdAt,
      user.artistName ?? null,
      user.telegram ?? null,
      "individual",
      null,
      null,
      null,
      null,
      null,
    ]
  )

  // В регистрации партнёрский код создаётся уже после фиксации пользователя и его прав.
  if (client) return user
  if (process.env.NODE_ENV === "development") {
    console.log("[cabinet-users] Created user", { id: user.id, email: user.email })
  }

  try {
    const { ensureReferralCode } = await import("@/lib/cabinet-referrals")
    const code = await ensureReferralCode(user.id, user.email)
    user.referralCode = code
  } catch (e) {
    console.error("[cabinet-users] ensureReferralCode failed", e)
  }

  return user
}

export async function updateCabinetUserPassword(
  id: string, newPassword: string, client?: PoolClient
): Promise<CabinetUser | null> {
  if (!client) return withTransaction(tx => updateCabinetUserPassword(id, newPassword, tx))
  const passwordHash = await bcrypt.hash(newPassword, 10)
  const row = await queryOne<CabinetUserRow>(
    `UPDATE cabinet_users SET password_hash = ? WHERE id = ? RETURNING ${USER_COLUMNS}`, [passwordHash, id], client
  )
  if (!row) return null
  await clientExecute(client, "DELETE FROM password_reset_tokens WHERE user_id = ?", [id])
  return rowToUser(row)
}

export async function touchAutopayReminderSent(userId: string, dueAt: string): Promise<void> {
  // Пока ставили письмо в очередь, пользователь мог перенести или отключить продление.
  await execute(
    `UPDATE cabinet_users SET autopay_last_reminder_sent_at = NOW()
     WHERE id = ? AND autopay_enabled
       AND date_trunc('milliseconds', autopay_next_charge_at) = ?::timestamptz`,
    [userId, dueAt]
  )
}

export async function setCabinetUserAutopay(
  id: string,
  params: {
    tbankRebillId?: string | null
    yookassaPaymentMethodId?: string | null
    autopayEnabled: boolean
    autopayPlanId: string | null
    autopayPeriod: "month" | "year" | null
    autopayPeriodsCount: number | null
    autopayNextChargeAt: string | null
    autopayLastReminderSentAt: string | null
  },
  client?: PoolClient
): Promise<CabinetUser | null> {
  const row = await queryOne<CabinetUserRow>(
    `
    UPDATE cabinet_users SET
      tbank_rebill_id = CASE WHEN ? THEN ? ELSE tbank_rebill_id END,
      yookassa_payment_method_id = CASE WHEN ? THEN ? ELSE yookassa_payment_method_id END,
      autopay_enabled = ?,
      autopay_plan_id = ?,
      autopay_period = ?,
      autopay_periods_count = ?,
      autopay_next_charge_at = ?,
      autopay_last_reminder_sent_at = ?
    WHERE id = ? RETURNING ${USER_COLUMNS}
  `,
    [
      params.tbankRebillId !== undefined, params.tbankRebillId ?? null,
      params.yookassaPaymentMethodId !== undefined, params.yookassaPaymentMethodId ?? null,
      params.autopayEnabled,
      params.autopayPlanId,
      params.autopayPeriod,
      params.autopayPeriodsCount,
      params.autopayNextChargeAt,
      params.autopayLastReminderSentAt,
      id,
    ],
    client
  )

  return row ? rowToUser(row) : null
}

export function cabinetUserHasAutopayBinding(user: Pick<CabinetUser, "tbankRebillId">): boolean {
  return Boolean(user.tbankRebillId?.trim())
}

export async function updateCabinetUserSubscription(
  id: string,
  subscriptionName: string | null,
  subscriptionExpiresAt: string | null,
  subscriptionTrackLimit?: number | null,
  client?: PoolClient
): Promise<CabinetUser | null> {
  if (!client) {
    return withTransaction(async (tx) => {
      await queryOne("SELECT id FROM cabinet_users WHERE id = ? FOR UPDATE", [id], tx)
      return updateCabinetUserSubscription(id, subscriptionName, subscriptionExpiresAt, subscriptionTrackLimit, tx)
    })
  }
  // Согласие на списание относится к выбранному тарифу, включая смену через админку.
  await clientExecute(client,
    `UPDATE cabinet_users SET autopay_enabled = FALSE, autopay_plan_id = NULL,
       autopay_period = NULL, autopay_periods_count = NULL, autopay_next_charge_at = NULL,
       autopay_last_reminder_sent_at = NULL, tbank_rebill_id = NULL, yookassa_payment_method_id = NULL
     WHERE id = ? AND autopay_enabled AND
       (subscription_name IS DISTINCT FROM ? OR autopay_plan_id IS DISTINCT FROM LOWER(?::text))`,
    [id, subscriptionName, subscriptionName]
  )
  const row = await queryOne<CabinetUserRow>(
    `UPDATE cabinet_users SET subscription_name = ?, subscription_expires_at = ?, subscription_track_limit = ?
     WHERE id = ? RETURNING ${USER_COLUMNS}`,
    [subscriptionName, subscriptionExpiresAt, subscriptionTrackLimit ?? null, id], client
  )
  return row ? rowToUser(row) : null
}

export async function updateCabinetUserPurchasedTracks(userId: string, addTracks: number): Promise<CabinetUser | null> {
  const user = await getCabinetUserById(userId)
  if (!user) return null

  const current = user.purchasedTracksBalance ?? 0
  const next = Math.max(0, current + addTracks)
  await execute("UPDATE cabinet_users SET purchased_tracks_balance = ? WHERE id = ?", [next, userId])

  if (process.env.NODE_ENV === "development") {
    console.log("[cabinet-users] Updated purchasedTracksBalance for user", { id: userId, email: user.email, addTracks, newBalance: next })
  }

  return getCabinetUserById(userId)
}

export async function updateCabinetUserBalance(id: string, balance: number): Promise<CabinetUser | null> {
  const user = await getCabinetUserById(id)
  if (!user) return null

  await execute("UPDATE cabinet_users SET streaming_balance = ? WHERE id = ?", [balance, id])

  if (process.env.NODE_ENV === "development") {
    console.log("[cabinet-users] Updated balance for user", { id, email: user.email, balance })
  }

  return getCabinetUserById(id)
}

export async function updateCabinetUserWalletBalance(
  id: string,
  balance: number
): Promise<CabinetUser | null> {
  const user = await getCabinetUserById(id)
  if (!user) return null

  await execute("UPDATE cabinet_users SET wallet_balance = ? WHERE id = ?", [balance, id])
  return getCabinetUserById(id)
}

/** Админ: точечное обновление полей профиля без строгой клиентской валидации кабинета. */
export async function updateCabinetUserAdminProfile(
  id: string,
  fields: Record<string, string | boolean | null | undefined>
): Promise<CabinetUser | null> {
  const user = await getCabinetUserById(id)
  if (!user) return null

  const allowed: Record<string, string> = {
    artistName: "artist_name",
    telegram: "telegram",
    vk: "vk",
    maxContact: "max_contact",
    phone: "phone",
    lastName: "last_name",
    firstName: "first_name",
    patronymic: "patronymic",
    registrationAddress: "registration_address",
    bankAccountNumber: "bank_account_number",
    bankBic: "bank_bic",
    bankName: "bank_name",
    bankCorrespondentAccount: "bank_correspondent_account",
    counterpartyType: "counterparty_type",
    companyFullName: "company_full_name",
    companyShortName: "company_short_name",
    inn: "inn",
    kpp: "kpp",
    ogrn: "ogrn",
    ogrnip: "ogrnip",
    legalAddress: "legal_address",
    postalAddress: "postal_address",
    ipFullName: "ip_full_name",
    signatoryFullName: "signatory_full_name",
    signatoryPosition: "signatory_position",
    signatoryAuthorityBasis: "signatory_authority_basis",
    documentsEmail: "documents_email",
    taxSystem: "tax_system",
    edoIdentifier: "edo_identifier",
  }

  const boolAllowed: Record<string, string> = {
    vatPayer: "vat_payer",
    edoRequired: "edo_required",
  }

  const sets: string[] = []
  const values: Array<string | boolean | null> = []

  for (const [key, column] of Object.entries(allowed)) {
    if (!(key in fields)) continue
    const raw = fields[key]
    if (raw === undefined) continue
    if (typeof raw === "boolean") continue
    const next =
      raw == null ? null : typeof raw === "string" ? nullIfEmpty(raw) : null
    sets.push(`${column} = ?`)
    values.push(next)
  }

  for (const [key, column] of Object.entries(boolAllowed)) {
    if (!(key in fields)) continue
    const raw = fields[key]
    if (typeof raw !== "boolean") continue
    sets.push(`${column} = ?`)
    values.push(raw)
  }

  if (sets.length === 0) return user

  values.push(id)
  await execute(`UPDATE cabinet_users SET ${sets.join(", ")} WHERE id = ?`, values)
  return getCabinetUserById(id)
}

export async function updateCabinetUserCounterpartyType(
  id: string,
  counterpartyType: CounterpartyType
): Promise<CabinetUser | null> {
  const user = await getCabinetUserById(id)
  if (!user) return null

  await execute("UPDATE cabinet_users SET counterparty_type = ? WHERE id = ?", [counterpartyType, id])

  if (process.env.NODE_ENV === "development") {
    console.log("[cabinet-users] Updated counterparty type", { id, email: user.email, counterpartyType })
  }

  return getCabinetUserById(id)
}

export async function updateCabinetUserArtistName(id: string, artistName: string | null): Promise<CabinetUser | null> {
  const user = await getCabinetUserById(id)
  if (!user) return null

  await execute("UPDATE cabinet_users SET artist_name = ? WHERE id = ?", [artistName?.trim() || null, id])

  if (process.env.NODE_ENV === "development") {
    console.log("[cabinet-users] Updated artistName for user", { id, email: user.email, artistName: artistName?.trim() || null })
  }

  return getCabinetUserById(id)
}

export async function updateCabinetUserDisabled(
  id: string,
  isDisabled: boolean
): Promise<CabinetUser | null> {
  const user = await getCabinetUserById(id)
  if (!user) return null

  await execute("UPDATE cabinet_users SET is_disabled = ? WHERE id = ?", [isDisabled, id])

  if (process.env.NODE_ENV === "development") {
    console.log("[cabinet-users] Updated disabled status for user", { id, email: user.email, isDisabled })
  }

  return getCabinetUserById(id)
}

function nullIfEmpty(value: string | undefined | null): string | null {
  const t = value?.trim()
  return t && t.length > 0 ? t : null
}

export async function updateCabinetUserProfile(
  id: string,
  params: ProfilePatchInput
): Promise<CabinetUser | null> {
  const user = await getCabinetUserById(id)
  if (!user) return null

  const shared = {
    counterparty_type: params.counterpartyType,
    phone: params.phone,
    telegram: params.telegram?.trim() || null,
    vk: nullIfEmpty(params.vk ?? null),
    max_contact: nullIfEmpty(params.maxContact ?? null),
    artist_name: nullIfEmpty(params.artistName ?? null),
    documents_email: nullIfEmpty(
      "documentsEmail" in params ? (params.documentsEmail as string | undefined) : null
    ),
    vat_payer: "vatPayer" in params && params.vatPayer != null ? params.vatPayer : null,
    tax_system: "taxSystem" in params ? nullIfEmpty(params.taxSystem ?? null) : null,
    edo_required: "edoRequired" in params ? Boolean(params.edoRequired) : false,
    edo_identifier:
      "edoRequired" in params && params.edoRequired
        ? nullIfEmpty(params.edoIdentifier ?? null)
        : null,
  }

  let typeFields: Record<string, string | boolean | null>

  /** Банковские реквизиты больше не редактируются в профиле - не затираем при пустом PATCH. */
  const keepBank = {
    account: user.bankAccountNumber ?? null,
    bic: user.bankBic ?? null,
    name: user.bankName ?? null,
    corr: user.bankCorrespondentAccount ?? null,
  }
  const nextBankAccount = nullIfEmpty(params.bankAccountNumber ?? null) ?? keepBank.account
  const nextBankBic = nullIfEmpty(params.bankBic ?? null) ?? keepBank.bic
  const nextBankName = nullIfEmpty(params.bankName ?? null) ?? keepBank.name
  const nextBankCorr = nullIfEmpty(params.bankCorrespondentAccount ?? null) ?? keepBank.corr

  if (params.counterpartyType === "individual") {
    typeFields = {
      last_name: params.lastName,
      first_name: params.firstName,
      patronymic: nullIfEmpty(params.patronymic ?? null),
      registration_address: params.registrationAddress.trim(),
      ip_full_name: null,
      company_full_name: null,
      company_short_name: null,
      inn: null,
      kpp: null,
      ogrn: null,
      ogrnip: null,
      legal_address: null,
      postal_address: null,
      signatory_full_name: null,
      signatory_position: null,
      signatory_authority_basis: null,
      bank_account_number: nextBankAccount,
      bank_bic: nextBankBic,
      bank_name: nextBankName,
      bank_correspondent_account: nextBankCorr,
    }
  } else if (params.counterpartyType === "sole_proprietor") {
    typeFields = {
      last_name: null,
      first_name: null,
      patronymic: nullIfEmpty(params.patronymic ?? null),
      registration_address: params.registrationAddress.trim(),
      ip_full_name: params.ipFullName.trim(),
      company_full_name: null,
      company_short_name: null,
      inn: params.inn,
      kpp: null,
      ogrn: null,
      ogrnip: params.ogrnip,
      legal_address: null,
      postal_address: null,
      signatory_full_name: null,
      signatory_position: null,
      signatory_authority_basis: null,
      bank_account_number: nextBankAccount,
      bank_bic: nextBankBic,
      bank_name: nextBankName,
      bank_correspondent_account: nextBankCorr,
    }
  } else {
    typeFields = {
      last_name: null,
      first_name: null,
      patronymic: null,
      registration_address: null,
      ip_full_name: null,
      company_full_name: params.companyFullName.trim(),
      company_short_name: nullIfEmpty(params.companyShortName ?? null),
      inn: params.inn,
      kpp: params.kpp,
      ogrn: params.ogrn,
      ogrnip: null,
      legal_address: params.legalAddress.trim(),
      postal_address: nullIfEmpty(params.postalAddress ?? null),
      signatory_full_name: params.signatoryFullName.trim(),
      signatory_position: params.signatoryPosition.trim(),
      signatory_authority_basis: params.signatoryAuthorityBasis.trim(),
      bank_account_number: nextBankAccount,
      bank_bic: nextBankBic,
      bank_name: nextBankName,
      bank_correspondent_account: nextBankCorr,
    }
  }

  await execute(
    `
    UPDATE cabinet_users
    SET
      counterparty_type = ?,
      last_name = ?,
      first_name = ?,
      patronymic = ?,
      phone = ?,
      telegram = ?,
      vk = ?,
      max_contact = ?,
      registration_address = ?,
      artist_name = ?,
      bank_account_number = ?,
      bank_bic = ?,
      bank_name = ?,
      bank_correspondent_account = ?,
      company_full_name = ?,
      company_short_name = ?,
      inn = ?,
      kpp = ?,
      ogrn = ?,
      ogrnip = ?,
      legal_address = ?,
      postal_address = ?,
      ip_full_name = ?,
      signatory_full_name = ?,
      signatory_position = ?,
      signatory_authority_basis = ?,
      documents_email = ?,
      vat_payer = ?,
      tax_system = ?,
      edo_required = ?,
      edo_identifier = ?
    WHERE id = ?
  `,
    [
      shared.counterparty_type,
      typeFields.last_name,
      typeFields.first_name,
      typeFields.patronymic,
      shared.phone,
      shared.telegram,
      shared.vk,
      shared.max_contact,
      typeFields.registration_address,
      shared.artist_name,
      typeFields.bank_account_number,
      typeFields.bank_bic,
      typeFields.bank_name,
      typeFields.bank_correspondent_account,
      typeFields.company_full_name,
      typeFields.company_short_name,
      typeFields.inn,
      typeFields.kpp,
      typeFields.ogrn,
      typeFields.ogrnip,
      typeFields.legal_address,
      typeFields.postal_address,
      typeFields.ip_full_name,
      typeFields.signatory_full_name,
      typeFields.signatory_position,
      typeFields.signatory_authority_basis,
      shared.documents_email,
      shared.vat_payer,
      shared.tax_system,
      shared.edo_required,
      shared.edo_identifier,
      id,
    ]
  )

  if (process.env.NODE_ENV === "development") {
    console.log("[cabinet-users] Updated cabinet user profile", {
      id,
      email: user.email,
      counterpartyType: params.counterpartyType,
    })
  }

  return getCabinetUserById(id)
}

export async function deleteCabinetUser(id: string): Promise<boolean> {
  const existing = await queryOne<{ email: string }>("SELECT email FROM cabinet_users WHERE id = ?", [id])
  if (!existing) return false

  const deletedAt = new Date().toISOString()
  await withTransaction(async (client) => {
    await clientExecute(client, "DELETE FROM cabinet_users WHERE id = ?", [id])
    await clientExecute(
      client,
      "INSERT INTO cabinet_user_deletions (id, email, deleted_at) VALUES (?, ?, ?)",
      [crypto.randomUUID(), existing.email, deletedAt]
    )
  })

  if (process.env.NODE_ENV === "development") {
    console.log("[cabinet-users] Deleted user", { id, email: existing.email, deletedAt })
  }

  return true
}
