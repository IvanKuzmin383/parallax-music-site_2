import { query } from "@/lib/database"
import { normalizeArtistKey, parseStreamingReportBuffer } from "./streaming-report-parse"
import { checkReportArtist, type ReportArtistEvidence, type ReportRecipients } from "./streaming-report-status"

export type { StreamingReportMatchResult } from "./streaming-report-status"

/** Один список на всю партию. Профиль и несколько слотов одного кабинета дают одного получателя. */
export async function loadReportRecipients(): Promise<ReportRecipients> {
  const rows = await query<{ user_id: string; artist_name: string }>(
    `SELECT id AS user_id, artist_name FROM cabinet_users
     WHERE COALESCE(is_disabled, false) = false AND artist_name IS NOT NULL
     UNION ALL
     SELECT s.user_id, s.artist_name FROM cabinet_user_artist_subscriptions s
     JOIN cabinet_users u ON u.id = s.user_id
     WHERE COALESCE(u.is_disabled, false) = false AND s.artist_name IS NOT NULL`,
  )
  const recipients = new Map<string, Set<string>>()
  for (const row of rows) {
    const key = normalizeArtistKey(row.artist_name)
    if (!key) continue
    const ids = recipients.get(key) ?? new Set<string>()
    ids.add(row.user_id)
    recipients.set(key, ids)
  }
  return recipients
}

export async function matchStreamingReport(params: ReportArtistEvidence, recipients?: ReportRecipients) {
  return checkReportArtist(params, recipients ?? await loadReportRecipients())
}

export async function inspectReport(buffer: Buffer, fileName: string, recipients: ReportRecipients) {
  const parsed = await parseStreamingReportBuffer(buffer, fileName)
  const match = await matchStreamingReport({
    fileName,
    artistsFromContent: parsed.artistsFromContent,
    artistDataIncomplete: parsed.artistDataIncomplete,
  }, recipients)
  return { parsed, match }
}

/** Одного имени файла всегда недостаточно для автоматического выбора кабинета. */
export function matchStreamingReportFileName(fileName: string) {
  return matchStreamingReport({ fileName })
}
