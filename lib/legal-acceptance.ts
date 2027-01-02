import crypto from "crypto"
import fs from "fs"
import path from "path"
import type { NextRequest } from "next/server"
import type { PoolClient } from "pg"
import { clientExecute, clientQuery, query, queryOne } from "./database"
import { archivedOfferByHash, legalDocument, sha256Buffer, snapshotPath } from "./legal-archive"

export { sha256Buffer }

export const DOCUMENT_KEY_PUBLIC_OFFER = "public_offer"
export const EVENT_LICENSE_TRACK_UPLOAD = "license_track_upload"
export const RESOURCE_TYPE_TRACK = "track"

const OFFER_FILE = path.join("data", legalDocument("offer").file)

export function getPublicOfferAbsolutePath(): string {
  return path.join(process.cwd(), OFFER_FILE)
}

/** Дата из строки "Последняя редакция: …" в шапке md, если есть */
export function extractRevisionLabelFromMarkdown(content: string): string | null {
  const m = content.match(/Последняя редакция:\s*(.+)/i)
  return m ? m[1].trim() : null
}

export function currentOffer() {
  const bytes = fs.readFileSync(getPublicOfferAbsolutePath())
  const hash = sha256Buffer(bytes)
  return { hash, revision: extractRevisionLabelFromMarkdown(bytes.toString("utf8")) || hash.slice(0, 16) }
}

export function acceptsCurrentOffer(consent: unknown, hash: unknown): boolean {
  return consent === true && typeof hash === "string" && currentOffer().hash === hash
}

export async function getOrCreateDocumentVersionId(
  client: PoolClient,
  offer = currentOffer()
): Promise<string> {
  const args = [DOCUMENT_KEY_PUBLIC_OFFER, offer.hash]
  const lookup = "SELECT id FROM legal_document_versions WHERE document_key = ? AND content_sha256 = ?"
  const [existing] = await clientQuery<{ id: string }>(client, lookup, args)
  if (existing) return existing.id
  const edition = archivedOfferByHash(offer.hash)
  if (!edition) throw new Error("Текст оферты не найден в архиве")
  await clientExecute(
    client,
    `INSERT INTO legal_document_versions (id, document_key, revision_label, content_sha256, source_path, created_at)
     VALUES (?, ?, ?, ?, ?, NOW()) ON CONFLICT (document_key, content_sha256) DO NOTHING`,
    [crypto.randomUUID(), DOCUMENT_KEY_PUBLIC_OFFER, offer.revision, offer.hash, snapshotPath(edition.hash)]
  )
  const [row] = await clientQuery<{ id: string }>(client, lookup, args)
  if (!row) throw new Error("Не удалось сохранить редакцию оферты")
  return row.id
}

export function getClientIp(request: NextRequest): string | null {
  const forwarded = request.headers.get("x-forwarded-for")
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim()
    if (first) return first
  }
  const realIp = request.headers.get("x-real-ip")?.trim()
  if (realIp) return realIp
  return null
}

export function getUserAgent(request: NextRequest): string | null {
  return request.headers.get("user-agent")?.slice(0, 2000) ?? null
}

export type RecordLicenseTrackParams = {
  userEmail: string
  trackId: string
  occurredAtIso: string
  clientIp: string | null
  userAgent: string | null
  backfilled?: boolean
  acceptedOfferHash?: string
}

export async function recordLicenseAcceptanceForTrack(
  client: PoolClient,
  params: RecordLicenseTrackParams
): Promise<void> {
  const offer = currentOffer()
  const explicit = params.acceptedOfferHash !== undefined
  if (explicit && (params.acceptedOfferHash !== offer.hash || params.backfilled)) {
    throw new Error("Изменилась редакция оферты. Подтвердите её заново.")
  }
  const documentVersionId = await getOrCreateDocumentVersionId(client, offer)
  // Ключ журнала - (resource_type, resource_id, event_type). Исторические записи
  // остаются отдельными, повтор явного согласия с той же редакцией идемпотентен.
  const eventType = explicit ? `license_track_submit:${documentVersionId}` : EVENT_LICENSE_TRACK_UPLOAD
  const metadataJson = explicit
    ? JSON.stringify({ source: "release_submit", consentOffer: true })
    : params.backfilled ? JSON.stringify({ backfilled: true }) : null
  await clientExecute(
    client,
    `INSERT INTO legal_acceptance_events (
      id, user_email, document_version_id, event_type, resource_type, resource_id,
      occurred_at, client_ip, user_agent, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (resource_type, resource_id, event_type) DO NOTHING`,
    [
      crypto.randomUUID(),
      params.userEmail,
      documentVersionId,
      eventType,
      RESOURCE_TYPE_TRACK,
      params.trackId,
      params.occurredAtIso,
      params.clientIp,
      params.userAgent,
      metadataJson,
    ]
  )
}

export const tryRecordLicenseAcceptanceForTrack = recordLicenseAcceptanceForTrack

export type TrackLicenseAcceptanceInput = {
  id: string
  userId: string
  createdAt?: string
}

/** Записать акцепт лицензии для нескольких треков (идемпотентно). */
export async function recordLicenseAcceptancesForTracks(
  client: PoolClient,
  tracks: TrackLicenseAcceptanceInput[],
  options?: { clientIp?: string | null; userAgent?: string | null; occurredAtIso?: string }
): Promise<void> {
  const occurredAtIso = options?.occurredAtIso ?? new Date().toISOString()
  for (const t of tracks) {
    await tryRecordLicenseAcceptanceForTrack(client, {
      userEmail: t.userId,
      trackId: t.id,
      occurredAtIso: t.createdAt ?? occurredAtIso,
      clientIp: options?.clientIp ?? null,
      userAgent: options?.userAgent ?? null,
    })
  }
}

export type LegalAcceptanceRow = {
  id: string
  userEmail: string
  documentVersionId: string
  documentKey: string
  revisionLabel: string
  contentSha256: string
  eventType: string
  resourceType: string
  resourceId: string
  occurredAt: string
  clientIp: string | null
  userAgent: string | null
  metadataJson: string | null
  trackName: string | null
}

const LEGAL_ACCEPTANCE_LIST_SELECT = `
  SELECT
    e.id,
    e.user_email AS "userEmail",
    e.document_version_id AS "documentVersionId",
    v.document_key AS "documentKey",
    v.revision_label AS "revisionLabel",
    v.content_sha256 AS "contentSha256",
    e.event_type AS "eventType",
    e.resource_type AS "resourceType",
    e.resource_id AS "resourceId",
    e.occurred_at AS "occurredAt",
    e.client_ip AS "clientIp",
    e.user_agent AS "userAgent",
    e.metadata_json AS "metadataJson",
    tr.track_name AS "trackName"
  FROM legal_acceptance_events e
  JOIN legal_document_versions v ON v.id = e.document_version_id
  LEFT JOIN tracks tr ON tr.id = e.resource_id AND e.resource_type = 'track'
`

export const LEGAL_ACCEPTANCE_PAGE_SIZE = 15

export async function countLegalAcceptances(options?: { email?: string }): Promise<number> {
  const email = options?.email?.trim()
  if (email) {
    const row = await queryOne<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM legal_acceptance_events e WHERE LOWER(e.user_email) = LOWER(?)`,
      [email]
    )
    return Number(row?.cnt ?? 0)
  }
  const row = await queryOne<{ cnt: string | number }>(
    `SELECT COUNT(*) AS cnt FROM legal_acceptance_events`
  )
  return Number(row?.cnt ?? 0)
}

export async function getLegalAcceptancesList(options: {
  limit: number
  offset: number
  email?: string
}): Promise<LegalAcceptanceRow[]> {
  const email = options.email?.trim()
  if (email) {
    return query<LegalAcceptanceRow>(
      `${LEGAL_ACCEPTANCE_LIST_SELECT}
       WHERE LOWER(e.user_email) = LOWER(?)
       ORDER BY e.occurred_at::timestamptz DESC
       LIMIT ? OFFSET ?`,
      [email, options.limit, options.offset]
    )
  }
  return query<LegalAcceptanceRow>(
    `${LEGAL_ACCEPTANCE_LIST_SELECT}
     ORDER BY e.occurred_at::timestamptz DESC
     LIMIT ? OFFSET ?`,
    [options.limit, options.offset]
  )
}

export async function getLegalAcceptancesByUserEmail(userEmail: string): Promise<LegalAcceptanceRow[]> {
  return getLegalAcceptancesList({
    email: userEmail,
    limit: 1_000_000,
    offset: 0,
  })
}
