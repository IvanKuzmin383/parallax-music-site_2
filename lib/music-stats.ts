import { createHash, randomUUID } from "node:crypto"
import type { PoolClient } from "pg"
import {
  clientExecute,
  execute,
  clientQuery,
  query,
  queryOne,
  withTransaction,
} from "./database"
import {
  ADMIN_TOP_TRACKS_MAX_PAGE,
  ADMIN_TOP_TRACKS_PAGE_SIZE,
  MUSIC_PLATFORM_LABELS,
  type MusicPlatformKey,
  type MusicStatsFile,
  type MusicStatsResponse,
  computeStatsFromMusicData,
  parseRuOrIsoDateToIso,
  type TopTrack,
} from "./music-stats-shared"

async function getLatestMusicImportMeta(platformKey: MusicPlatformKey): Promise<{
  source: string | null
  exportedAt: string | null
  totalRows: number
  totalTracksInFile: number
} | null> {
  const row = await queryOne<{
    source: string | null
    exported_at: string | null
    total_rows: number
    total_tracks_in_file: number
  }>(
    `
        SELECT
          source,
          exported_at,
          total_rows,
          total_tracks_in_file
        FROM music_stat_imports
        WHERE platform_key = ?
        ORDER BY created_at DESC
        LIMIT 1
      `,
    [platformKey]
  )

  if (!row) return null

  return {
    source: row.source ?? null,
    exportedAt: row.exported_at ?? null,
    totalRows: row.total_rows ?? 0,
    totalTracksInFile: row.total_tracks_in_file ?? 0,
  }
}

const TITLE_NORM_SQL =
  "REPLACE(REPLACE(REPLACE(REPLACE(LOWER(t.title), ' ', ''), '-', ''), '-', ''), '-', '')"

/** Нормализация названия для сравнения (пробелы и дефисы убраны). */
function titleNormSql(columnRef: string): string {
  return `REPLACE(REPLACE(REPLACE(REPLACE(LOWER(${columnRef}), ' ', ''), '-', ''), '-', ''), '-', '')`
}

/**
 * Нормализация артиста для матча: feat./feat/&/, → один вид, без пробелов/дефисов.
 * Порядок имён не меняет (для DMB приоритетнее ISRC/UPC).
 */
function artistNormSql(columnRef: string): string {
  return `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
    LOWER(${columnRef}),
    'feat.', ' '),
    ' feat ', ' '),
    '&', ' '),
    ',', ' '),
    ' ', ''),
    '-', ''),
    '-', '')`
}

/** ISRC из DMB track_key `ISRC:…|EAN:…|CAT:…` и из tracks.isrc - только A-Z0-9. */
function isrcNormSql(columnRef: string): string {
  return `NULLIF(UPPER(REGEXP_REPLACE(COALESCE(${columnRef}, ''), '[^A-Za-z0-9]', '', 'g')), '')`
}

/** UPC/EAN - только цифры. */
function upcNormSql(columnRef: string): string {
  return `NULLIF(REGEXP_REPLACE(COALESCE(${columnRef}, ''), '[^0-9]', '', 'g'), '')`
}

function normalizeTrackTitleForMatch(title: string): string {
  return title
    .toLowerCase()
    .replace(/[\s\---]+/g, "")
    .trim()
}

const rebuiltCabinetTrackMapPlatforms = new Set<MusicPlatformKey>()

export const ADMIN_CABINET_MUSIC_TRACK_MAP_PAGE_SIZE = 15
export const ADMIN_CABINET_MUSIC_TRACK_MAP_MAX_LIMIT = 100

export type AdminCabinetMusicTrackMapRow = {
  userId: string
  platformKey: MusicPlatformKey
  trackKey: string
  cabinetTrackId: string
  matchedAt: string
  importTrackTitle: string | null
  importTrackAuthor: string | null
  cabinetTrackName: string | null
  cabinetArtistName: string | null
}

export async function listCabinetMusicTrackMapPage(args: {
  platformKey?: MusicPlatformKey | null
  userId?: string | null
  trackKey?: string | null
  cabinetTrackId?: string | null
  limit?: number
  offset?: number
}): Promise<{
  rows: AdminCabinetMusicTrackMapRow[]
  total: number
  limit: number
  offset: number
  hasMore: boolean
}> {
  const limit = Math.min(
    Math.max(1, Math.floor(args.limit ?? ADMIN_CABINET_MUSIC_TRACK_MAP_PAGE_SIZE)),
    ADMIN_CABINET_MUSIC_TRACK_MAP_MAX_LIMIT
  )
  const offset = Math.max(0, Math.floor(args.offset ?? 0))

  const whereParts: string[] = []
  const params: string[] = []

  const platformKey = args.platformKey?.trim()
  if (platformKey && platformKey in MUSIC_PLATFORM_LABELS) {
    whereParts.push("m.platform_key = ?")
    params.push(platformKey)
  }

  const userIdFilter = args.userId?.trim().toLowerCase()
  if (userIdFilter) {
    whereParts.push("LOWER(m.user_id) LIKE ?")
    params.push(`%${userIdFilter}%`)
  }

  const trackKeyFilter = args.trackKey?.trim()
  if (trackKeyFilter) {
    whereParts.push("m.track_key LIKE ?")
    params.push(`%${trackKeyFilter}%`)
  }

  const cabinetTrackIdFilter = args.cabinetTrackId?.trim()
  if (cabinetTrackIdFilter) {
    whereParts.push("m.cabinet_track_id LIKE ?")
    params.push(`%${cabinetTrackIdFilter}%`)
  }

  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : ""

  const totalRow = await queryOne<{ total?: string | number }>(
    `
        SELECT COUNT(*) AS total
        FROM cabinet_music_track_map m
        ${whereSql}
      `,
    params
  )
  const total = Number(totalRow?.total ?? 0)

  const rows = await query<AdminCabinetMusicTrackMapRow>(
    `
        SELECT
          m.user_id AS "userId",
          m.platform_key AS "platformKey",
          m.track_key AS "trackKey",
          m.cabinet_track_id AS "cabinetTrackId",
          m.matched_at AS "matchedAt",
          p.title AS "importTrackTitle",
          p.author AS "importTrackAuthor",
          c.track_name AS "cabinetTrackName",
          c.artist_name AS "cabinetArtistName"
        FROM cabinet_music_track_map m
        LEFT JOIN music_platform_tracks p
          ON p.platform_key = m.platform_key AND p.track_key = m.track_key
        LEFT JOIN tracks c
          ON c.id = m.cabinet_track_id
        ${whereSql}
        ORDER BY m.matched_at DESC, m.user_id ASC, m.platform_key ASC, m.track_key ASC
        LIMIT ?
        OFFSET ?
      `,
    [...params, limit, offset]
  )

  return {
    rows,
    total,
    limit,
    offset,
    hasMore: offset + rows.length < total,
  }
}

export async function updateCabinetMusicTrackMapEntry(args: {
  userId: string
  platformKey: MusicPlatformKey
  trackKey: string
  cabinetTrackId: string
}): Promise<void> {
  const userId = args.userId.trim().toLowerCase()
  const platformKey = args.platformKey
  const trackKey = args.trackKey.trim()
  const cabinetTrackId = args.cabinetTrackId.trim()

  if (!userId || !trackKey || !cabinetTrackId) {
    throw new Error("missing_required_fields")
  }
  if (!(platformKey in MUSIC_PLATFORM_LABELS)) {
    throw new Error("invalid_platform_key")
  }

  const exists = await queryOne(
    `
        SELECT 1
        FROM cabinet_music_track_map
        WHERE user_id = ?
          AND platform_key = ?
          AND track_key = ?
        LIMIT 1
      `,
    [userId, platformKey, trackKey]
  )

  if (!exists) {
    throw new Error("map_entry_not_found")
  }

  const ownerTrack = await queryOne<{ id: string }>(
    `
        SELECT id
        FROM tracks
        WHERE id = ?
          AND LOWER(user_id) = ?
        LIMIT 1
      `,
    [cabinetTrackId, userId]
  )

  if (!ownerTrack) {
    throw new Error("cabinet_track_not_found_for_user")
  }

  await execute(
    `
      UPDATE cabinet_music_track_map
      SET cabinet_track_id = ?,
          matched_at = ?
      WHERE user_id = ?
        AND platform_key = ?
        AND track_key = ?
    `,
    [cabinetTrackId, new Date().toISOString(), userId, platformKey, trackKey]
  )
}

async function rebuildCabinetMusicTrackMapForPlatformWithClient(
  client: PoolClient,
  platformKey: MusicPlatformKey,
  matchedAtIso: string
): Promise<void> {
  const tn = titleNormSql
  const an = artistNormSql
  const isrcFromKey = "substring(p.track_key from 'ISRC:([^|]+)')"
  const eanFromKey = "substring(p.track_key from 'EAN:([^|]+)')"

  await clientExecute(client, `DELETE FROM cabinet_music_track_map WHERE platform_key = ?`, [
    platformKey,
  ])

  // Гибрид: 1) ISRC (DMB), 2) UPC/EAN (DMB),
  // 3) title + norm(artist) ИЛИ title + алиас артиста пользователя (смена имени).
  // DISTINCT ON берёт лучший match_prio; при равном - меньший cabinet_track_id.
  await clientExecute(
    client,
    `
      INSERT INTO cabinet_music_track_map (
        user_id,
        platform_key,
        track_key,
        cabinet_track_id,
        matched_at
      )
      SELECT DISTINCT ON (user_id, platform_key, track_key)
        user_id,
        platform_key,
        track_key,
        cabinet_track_id,
        ? AS matched_at
      FROM (
        SELECT
          LOWER(TRIM(c.user_id)) AS user_id,
          p.platform_key,
          p.track_key,
          c.id AS cabinet_track_id,
          1 AS match_prio
        FROM music_platform_tracks p
        JOIN tracks c
          ON ${isrcNormSql("c.isrc")} = ${isrcNormSql(isrcFromKey)}
        WHERE p.platform_key = ?
          AND p.track_key LIKE 'ISRC:%'
          AND c.user_id IS NOT NULL
          AND TRIM(c.user_id) <> ''
          AND NULLIF(TRIM(COALESCE(c.isrc, '')), '') IS NOT NULL

        UNION ALL

        SELECT
          LOWER(TRIM(c.user_id)) AS user_id,
          p.platform_key,
          p.track_key,
          c.id AS cabinet_track_id,
          2 AS match_prio
        FROM music_platform_tracks p
        JOIN tracks c
          ON ${upcNormSql("c.upc")} = ${upcNormSql(eanFromKey)}
        WHERE p.platform_key = ?
          AND p.track_key LIKE 'ISRC:%'
          AND c.user_id IS NOT NULL
          AND TRIM(c.user_id) <> ''
          AND NULLIF(TRIM(COALESCE(c.upc, '')), '') IS NOT NULL

        UNION ALL

        SELECT
          LOWER(TRIM(c.user_id)) AS user_id,
          p.platform_key,
          p.track_key,
          c.id AS cabinet_track_id,
          3 AS match_prio
        FROM music_platform_tracks p
        JOIN tracks c
          ON ${tn("c.track_name")} = ${tn("p.title")}
         AND (
           ${an("c.artist_name")} = ${an("p.author")}
           OR EXISTS (
             SELECT 1
             FROM music_artist_aliases a
             WHERE LOWER(TRIM(a.user_id)) = LOWER(TRIM(c.user_id))
               AND ${an("a.alias")} = ${an("p.author")}
           )
         )
        WHERE p.platform_key = ?
          AND c.user_id IS NOT NULL
          AND TRIM(c.user_id) <> ''
      ) matched
      ORDER BY user_id, platform_key, track_key, match_prio ASC, cabinet_track_id ASC
    `,
    [matchedAtIso, platformKey, platformKey, platformKey]
  )
}

export async function rebuildCabinetMusicTrackMapForPlatform(
  platformKey: MusicPlatformKey
): Promise<void> {
  const nowIso = new Date().toISOString()
  await withTransaction(async (client) => {
    await rebuildCabinetMusicTrackMapForPlatformWithClient(client, platformKey, nowIso)
  })
  rebuiltCabinetTrackMapPlatforms.add(platformKey)
}

async function ensureCabinetMusicTrackMaps(platformKeys: MusicPlatformKey[]): Promise<void> {
  const unchecked = platformKeys.filter((key) => !rebuiltCabinetTrackMapPlatforms.has(key))
  if (!unchecked.length) return

  // На холодном старте проверяем все площадки сразу. Пустая площадка
  // получит соответствия при первом импорте, вместе с записью статистики.
  const missing = await query<{ platform_key: MusicPlatformKey }>(
    `SELECT p.platform_key FROM unnest(?::text[]) AS p(platform_key)
     WHERE NOT EXISTS (SELECT 1 FROM cabinet_music_track_map m WHERE m.platform_key = p.platform_key)
       AND EXISTS (SELECT 1 FROM music_platform_tracks t WHERE t.platform_key = p.platform_key)`,
    [unchecked]
  )
  for (const { platform_key } of missing) {
    await rebuildCabinetMusicTrackMapForPlatform(platform_key)
  }
  for (const key of unchecked) rebuiltCabinetTrackMapPlatforms.add(key)
}

function isStatsDateYmd(value: string | null | undefined): value is string {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

/**
 * Пагинация рейтинга треков для админки: из `music_platform_track_daily_plays`, а не из урезанной `music_platform_top_tracks`.
 */
export async function getAdminMusicStatsTopTracksPage(args: {
  platformKeys: MusicPlatformKey[]
  artist?: string
  filters?: { albumId?: string | null; trackId?: string | null; trackTitle?: string | null }
  dateFrom?: string | null
  dateTo?: string | null
  offset: number
  limit: number
}): Promise<{ tracks: TopTrack[]; hasMore: boolean }> {
  const rawKeys = [...new Set(args.platformKeys)].filter((k) => k in MUSIC_PLATFORM_LABELS)
  if (rawKeys.length === 0) return { tracks: [], hasMore: false }

  const limit = Math.min(Math.max(1, Math.floor(args.limit)), ADMIN_TOP_TRACKS_MAX_PAGE)
  const offset = Math.max(0, Math.floor(args.offset))
  const fetchLimit = limit + 1

  const artistTerm = args.artist?.trim()
  const hasArtistFilter = !!artistTerm
  const albumId = args.filters?.albumId?.trim() ? args.filters!.albumId!.trim() : null
  const trackId = args.filters?.trackId?.trim() ? args.filters!.trackId!.trim() : null
  const directTrackTitle = args.filters?.trackTitle?.trim() ? args.filters!.trackTitle!.trim() : null
  let dateFrom = isStatsDateYmd(args.dateFrom) ? args.dateFrom : null
  let dateTo = isStatsDateYmd(args.dateTo) ? args.dateTo : null
  if (dateFrom && dateTo && dateFrom > dateTo) {
    const tmp = dateFrom
    dateFrom = dateTo
    dateTo = tmp
  }

  const trackTitleFromTrackId =
    !directTrackTitle && trackId
      ? (
          await queryOne<{ track_name: string }>(
            `
              SELECT track_name
              FROM tracks
              WHERE id = ?
              LIMIT 1
            `,
            [trackId]
          )
        )?.track_name?.trim() || null
      : null

  const trackTitle = directTrackTitle ?? trackTitleFromTrackId
  const hasReleaseFilter = !!albumId || !!trackId || !!trackTitle

  const joinTracks = albumId || (trackId && !trackTitle) ? "JOIN tracks c ON c.id = d.track_key" : ""

  const whereParts: string[] = []
  const params: Array<string | number> = []

  if (rawKeys.length === 1) {
    whereParts.push("d.platform_key = ?")
    params.push(rawKeys[0]!)
  } else {
    whereParts.push(`d.platform_key IN (${rawKeys.map(() => "?").join(",")})`)
    params.push(...rawKeys)
  }

  if (hasArtistFilter) {
    const likeTerm = `${artistTerm!.toLowerCase()}%`
    whereParts.push("LOWER(t.author) LIKE ?")
    params.push(likeTerm)
  }
  if (trackTitle) {
    const normalizedTrackTitle = normalizeTrackTitleForMatch(trackTitle)
    whereParts.push(`${TITLE_NORM_SQL} LIKE ?`)
    params.push(`%${normalizedTrackTitle}%`)
  } else if (trackId) {
    whereParts.push("c.id = ?")
    params.push(trackId)
  }
  if (albumId) {
    whereParts.push("c.album_id = ?")
    params.push(albumId)
  }
  if (dateFrom) {
    whereParts.push("d.stat_date >= ?")
    params.push(dateFrom)
  }
  if (dateTo) {
    whereParts.push("d.stat_date <= ?")
    params.push(dateTo)
  }

  const whereSql = whereParts.join(" AND ")
  const useMergedRanking = rawKeys.length > 1

  const rows = (
    useMergedRanking
      ? await query<{ title: string; author: string; plays: string | number }>(
          `
              SELECT
                MAX(t.author) AS author,
                MAX(t.title) AS title,
                SUM(d.plays) AS plays
              FROM music_platform_track_daily_plays d
              JOIN music_platform_tracks t
                ON t.platform_key = d.platform_key AND t.track_key = d.track_key
              ${joinTracks}
              WHERE ${whereSql}
              GROUP BY LOWER(t.author) || '__' || LOWER(t.title)
              ORDER BY plays DESC
              LIMIT ? OFFSET ?
            `,
          [...params, fetchLimit, offset]
        )
      : await query<{ title: string; author: string; plays: string | number }>(
          `
              SELECT
                MAX(t.title) AS title,
                MAX(t.author) AS author,
                SUM(d.plays) AS plays
              FROM music_platform_track_daily_plays d
              JOIN music_platform_tracks t
                ON t.platform_key = d.platform_key AND t.track_key = d.track_key
              ${joinTracks}
              WHERE ${whereSql}
              GROUP BY d.track_key
              ORDER BY plays DESC
              LIMIT ? OFFSET ?
            `,
          [...params, fetchLimit, offset]
        )
  ) as Array<{ title: string; author: string; plays: number }>

  const hasMore = rows.length > limit
  const slice = rows.slice(0, limit)
  return {
    tracks: slice.map((r) => ({ title: r.title, author: r.author, plays: Number(r.plays) || 0 })),
    hasMore,
  }
}

export async function getMusicStatsByPlatformKey(
  platformKey: MusicPlatformKey
): Promise<MusicStatsResponse> {
  return getMusicStatsByPlatformKeyWithArtist(platformKey)
}

export async function getMusicStatsByPlatformKeyWithArtist(
  platformKey: MusicPlatformKey,
  artist?: string,
  filters?: { albumId?: string | null; trackId?: string | null; trackTitle?: string | null }
): Promise<MusicStatsResponse> {
  const importMeta = await getLatestMusicImportMeta(platformKey)

  const artistTerm = artist?.trim()
  const hasArtistFilter = !!artistTerm
  const albumId = filters?.albumId?.trim() ? filters?.albumId?.trim() : null
  const trackId = filters?.trackId?.trim() ? filters?.trackId?.trim() : null
  const directTrackTitle = filters?.trackTitle?.trim() ? filters?.trackTitle?.trim() : null

  const trackTitleFromTrackId =
    !directTrackTitle && trackId
      ? (
          await queryOne<{ track_name: string }>(
            `
              SELECT track_name
              FROM tracks
              WHERE id = ?
              LIMIT 1
            `,
            [trackId]
          )
        )?.track_name?.trim() || null
      : null

  const trackTitle = directTrackTitle ?? trackTitleFromTrackId
  const hasReleaseFilter = !!albumId || !!trackId || !!trackTitle

  if (!hasArtistFilter && !hasReleaseFilter) {
    const dailyRows = await query<{
      stat_date: string
      total_plays: number
      tracks_with_plays: number
    }>(
      `
          SELECT stat_date, total_plays, tracks_with_plays
          FROM music_platform_daily_stats
          WHERE platform_key = ?
          ORDER BY stat_date ASC
        `,
      [platformKey]
    )

    const topSlice = await getAdminMusicStatsTopTracksPage({
      platformKeys: [platformKey],
      filters: {},
      offset: 0,
      limit: ADMIN_TOP_TRACKS_PAGE_SIZE,
    })

    const totalsRow = await queryOne<{
      total_plays: string | number
      days_count: string | number
      tracks_in_db: string | number
    }>(
      `
          SELECT
            COALESCE(SUM(total_plays), 0) AS total_plays,
            COUNT(*) AS days_count,
            COALESCE((SELECT COUNT(DISTINCT track_key) FROM music_platform_track_daily_plays WHERE platform_key = ?), 0) AS tracks_in_db
          FROM music_platform_daily_stats
          WHERE platform_key = ?
        `,
      [platformKey, platformKey]
    )

    const countryRows = await query<{ date: string; country: string; plays: string | number }>(
      `
          SELECT stat_date AS date, country, SUM(plays) AS plays
          FROM music_platform_track_daily_plays_by_country
          WHERE platform_key = ?
          GROUP BY stat_date, country
          ORDER BY stat_date ASC, country ASC
        `,
      [platformKey]
    )

    return {
      source: importMeta?.source ?? null,
      platformKey,
      platformLabel: MUSIC_PLATFORM_LABELS[platformKey],
      exportedAt: importMeta?.exportedAt ?? null,
      totalRows: importMeta?.totalRows ?? 0,
      totalTracksInFile: Number(totalsRow?.tracks_in_db ?? 0),
      totalPlays: Number(totalsRow?.total_plays ?? 0),
      daysCount: Number(totalsRow?.days_count ?? 0),
      dailyStats: dailyRows.map((r) => ({
        date: r.stat_date,
        totalPlays: r.total_plays,
        tracksWithPlays: r.tracks_with_plays,
      })),
      topTracks: topSlice.tracks,
      countryStatsByDate: countryRows.map((r) => ({
        date: r.date,
        country: r.country,
        plays: Number(r.plays) || 0,
      })),
    }
  }

  const whereParts: string[] = ["d.platform_key = ?"]
  const params: Array<string> = [platformKey]

  const joinTracks = albumId || (trackId && !trackTitle) ? "JOIN tracks c ON c.id = d.track_key" : ""
  if (hasArtistFilter) {
    const likeTerm = `${artistTerm!.toLowerCase()}%`
    whereParts.push("LOWER(t.author) LIKE ?")
    params.push(likeTerm)
  }
  if (trackTitle) {
    const normalizedTrackTitle = normalizeTrackTitleForMatch(trackTitle)
    whereParts.push(`${TITLE_NORM_SQL} LIKE ?`)
    params.push(`%${normalizedTrackTitle}%`)
  } else if (trackId) {
    whereParts.push("c.id = ?")
    params.push(trackId)
  }
  if (albumId) {
    whereParts.push("c.album_id = ?")
    params.push(albumId)
  }

  const whereSql = whereParts.join(" AND ")

  const dailyRows = await query<{
    stat_date: string
    total_plays: string | number
    tracks_with_plays: string | number
  }>(
    `
        SELECT
          d.stat_date,
          COALESCE(SUM(d.plays), 0) AS total_plays,
          COUNT(DISTINCT d.track_key) AS tracks_with_plays
        FROM music_platform_track_daily_plays d
        JOIN music_platform_tracks t
          ON t.platform_key = d.platform_key AND t.track_key = d.track_key
        ${joinTracks}
        WHERE ${whereSql}
        GROUP BY d.stat_date
        ORDER BY d.stat_date ASC
      `,
    params
  )

  const topSlice = await getAdminMusicStatsTopTracksPage({
    platformKeys: [platformKey],
    artist: artistTerm,
    filters: { albumId, trackId, trackTitle: directTrackTitle },
    offset: 0,
    limit: ADMIN_TOP_TRACKS_PAGE_SIZE,
  })

  const totalsRow = await queryOne<{
    total_plays: string | number
    days_count: string | number
    tracks_in_db: string | number
  }>(
    `
        SELECT
          COALESCE(SUM(d.plays), 0) AS total_plays,
          COUNT(DISTINCT d.stat_date) AS days_count,
          COALESCE(COUNT(DISTINCT d.track_key), 0) AS tracks_in_db
        FROM music_platform_track_daily_plays d
        JOIN music_platform_tracks t
          ON t.platform_key = d.platform_key AND t.track_key = d.track_key
        ${joinTracks}
        WHERE ${whereSql}
      `,
    params
  )

  const countryRows = await query<{ date: string; country: string; plays: string | number }>(
    `
        SELECT
          d.stat_date AS date,
          d.country,
          COALESCE(SUM(d.plays), 0) AS plays
        FROM music_platform_track_daily_plays_by_country d
        JOIN music_platform_tracks t
          ON t.platform_key = d.platform_key AND t.track_key = d.track_key
        ${joinTracks}
        WHERE ${whereSql}
        GROUP BY d.stat_date, d.country
        ORDER BY d.stat_date ASC, d.country ASC
      `,
    params
  )

  return {
    source: importMeta?.source ?? null,
    platformKey,
    platformLabel: `${MUSIC_PLATFORM_LABELS[platformKey]}${
      hasArtistFilter ? ` • ${artistTerm}` : ""
    }${hasReleaseFilter ? ` • filtered` : ""}`,
    exportedAt: importMeta?.exportedAt ?? null,
    totalRows: importMeta?.totalRows ?? 0,
    totalTracksInFile: Number(totalsRow?.tracks_in_db ?? 0),
    totalPlays: Number(totalsRow?.total_plays ?? 0),
    daysCount: Number(totalsRow?.days_count ?? 0),
    dailyStats: dailyRows.map((r) => ({
      date: r.stat_date,
      totalPlays: Number(r.total_plays) || 0,
      tracksWithPlays: Number(r.tracks_with_plays) || 0,
    })),
    topTracks: topSlice.tracks,
    countryStatsByDate: countryRows.map((r) => ({
      date: r.date,
      country: r.country,
      plays: Number(r.plays) || 0,
    })),
  }
}

const CABINET_TRACK_JOIN = `
    JOIN cabinet_music_track_map m
      ON m.platform_key = d.platform_key
     AND m.track_key = d.track_key
    JOIN tracks c
      ON c.id = m.cabinet_track_id
     AND LOWER(TRIM(c.user_id)) = m.user_id
  `

/**
 * Полный рейтинг треков кабинета: SUM по всем дням, группировка по релизу (cabinet_track_id).
 * Без LIMIT на площадку - в отличие от устаревшего среза top-10 по track_key.
 */
export async function getCabinetMusicStatsTopTracks(args: {
  cabinetUserEmail: string
  platformKeys: MusicPlatformKey[]
  filters?: { albumId?: string | null; trackIds?: string[] | null }
  dateFrom?: string | null
  dateTo?: string | null
}): Promise<TopTrack[]> {
  const email = args.cabinetUserEmail.trim()
  const platformKeys = [...new Set(args.platformKeys)].filter((k) => k in MUSIC_PLATFORM_LABELS)
  if (!email || platformKeys.length === 0) return []

  await ensureCabinetMusicTrackMaps(platformKeys)

  const albumId = args.filters?.albumId?.trim() ? args.filters.albumId.trim() : null
  const trackIds = (args.filters?.trackIds ?? []).map((id) => id.trim()).filter((id) => id.length > 0)
  const userId = email.toLowerCase()
  let dateFrom = isStatsDateYmd(args.dateFrom) ? args.dateFrom : null
  let dateTo = isStatsDateYmd(args.dateTo) ? args.dateTo : null
  if (dateFrom && dateTo && dateFrom > dateTo) {
    const tmp = dateFrom
    dateFrom = dateTo
    dateTo = tmp
  }

  const whereParts: string[] = []
  const params: string[] = []

  if (platformKeys.length === 1) {
    whereParts.push("d.platform_key = ?")
    params.push(platformKeys[0]!)
  } else {
    whereParts.push(`d.platform_key IN (${platformKeys.map(() => "?").join(",")})`)
    params.push(...platformKeys)
  }

  whereParts.push("m.user_id = ?")
  params.push(userId)

  if (trackIds.length > 0) {
    whereParts.push(`c.id IN (${trackIds.map(() => "?").join(",")})`)
    params.push(...trackIds)
  } else if (albumId) {
    whereParts.push("c.album_id = ?")
    params.push(albumId)
  }
  if (dateFrom) {
    whereParts.push("d.stat_date >= ?")
    params.push(dateFrom)
  }
  if (dateTo) {
    whereParts.push("d.stat_date <= ?")
    params.push(dateTo)
  }

  const whereSql = whereParts.join(" AND ")

  const rows = await query<{ title: string; author: string; plays: string | number }>(
    `
        SELECT
          c.track_name AS title,
          c.artist_name AS author,
          SUM(d.plays) AS plays
        FROM music_platform_track_daily_plays d
        ${CABINET_TRACK_JOIN}
        WHERE ${whereSql}
        GROUP BY m.cabinet_track_id, c.track_name, c.artist_name
        HAVING SUM(d.plays) > 0
        ORDER BY SUM(d.plays) DESC
      `,
    params
  )

  return rows.map((r) => ({
    title: r.title,
    author: r.author,
    plays: Number(r.plays) || 0,
  }))
}

type CabinetStatsFilters = { albumId?: string | null; trackIds?: string[] | null }

type CabinetSeriesRow = {
  platform_key: MusicPlatformKey
  comparison_id: string | null
}

/**
 * Общий график и сравнения за весь доступный период. Каждая строка попадает
 * в график по его фильтру и независимо в сравнение по ID трека.
 * Период дат применяется отдельно, только к сводному рейтингу.
 */
export async function getCabinetMusicStatsSeries(
  cabinetUserEmail: string,
  platformKeys: MusicPlatformKey[],
  filters?: CabinetStatsFilters,
  compareIds: string[] = []
) {
  const keys = [...new Set(platformKeys)]
  const userId = cabinetUserEmail.trim().toLowerCase()
  const trackIds = (filters?.trackIds ?? []).map((id) => id.trim()).filter(Boolean)
  const albumId = filters?.albumId?.trim()
  const comparisons = [...new Set(compareIds)]
  const series = new Map<string | null, Map<MusicPlatformKey, MusicStatsResponse>>()

  if (userId) await ensureCabinetMusicTrackMaps(keys)
  const imports = keys.length ? await query<{
    platform_key: MusicPlatformKey
    source: string | null
    exported_at: string | null
    total_rows: number
  }>(
    `SELECT k.platform_key, latest.source, latest.exported_at, latest.total_rows
     FROM unnest(?::text[]) AS k(platform_key)
     CROSS JOIN LATERAL (
       SELECT source, exported_at, total_rows
       FROM music_stat_imports WHERE platform_key = k.platform_key
       ORDER BY created_at DESC LIMIT 1
     ) latest`,
    [keys]
  ) : []
  const metaByKey = new Map(imports.map((row) => [row.platform_key, row]))
  for (const id of [null, ...comparisons]) {
    const byKey = new Map<MusicPlatformKey, MusicStatsResponse>()
    series.set(id, byKey)
    const filtered = id !== null || trackIds.length > 0 || !!albumId
    const suffix = filtered ? " • мои релизы (фильтр)" : " • мои релизы"
    for (const key of keys) {
      const meta = metaByKey.get(key)
      byKey.set(key, {
        source: meta?.source ?? null,
        platformKey: key,
        platformLabel: MUSIC_PLATFORM_LABELS[key] + (userId ? suffix : ""),
        exportedAt: meta?.exported_at ?? null,
        totalRows: meta?.total_rows ?? 0,
        totalTracksInFile: 0,
        totalPlays: 0,
        daysCount: 0,
        dailyStats: [],
        topTracks: [],
        countryStatsByDate: [],
      })
    }
  }

  function result() {
    const platforms = (id: string | null) => platformKeys.map((key) => series.get(id)!.get(key)!)
    return {
      chart: platforms(null),
      compare: compareIds.map((trackId) => ({ trackId, platforms: platforms(trackId) })),
    }
  }
  if (!userId || !keys.length) return result()

  const target = (row: CabinetSeriesRow) => series.get(row.comparison_id)!.get(row.platform_key)!
  const params: unknown[] = []
  let chartFilter = "TRUE"
  if (trackIds.length) {
    chartFilter = "c.id = ANY(?::text[])"
    params.push(trackIds)
  } else if (albumId) {
    chartFilter = "c.album_id = ?"
    params.push(albumId)
  }

  // Дублируем только трек, одновременно выбранный для графика и сравнения.
  // Несколько импортированных ключей могут соответствовать одному треку.
  const scope = `
    ${CABINET_TRACK_JOIN}
    CROSS JOIN LATERAL (
      SELECT NULL::text AS comparison_id WHERE ${chartFilter}
      ${comparisons.length ? "UNION ALL SELECT c.id WHERE c.id = ANY(?::text[])" : ""}
    ) s
    WHERE m.user_id = ? AND d.platform_key = ANY(?::text[])`
  if (comparisons.length) params.push(comparisons)
  params.push(userId, keys)

  const dailyRows = await query<CabinetSeriesRow & {
    stat_date: string
    total_plays: string | number
    tracks_with_plays: string | number
  }>(
    `SELECT d.platform_key, s.comparison_id, d.stat_date, SUM(d.plays) AS total_plays,
            COUNT(DISTINCT m.cabinet_track_id) AS tracks_with_plays
     FROM music_platform_track_daily_plays d
     ${scope}
     GROUP BY d.platform_key, s.comparison_id, d.stat_date
     ORDER BY d.stat_date`,
    params
  )
  for (const row of dailyRows) {
    const stats = target(row)
    const totalPlays = Number(row.total_plays) || 0
    stats.dailyStats.push({
      date: row.stat_date,
      totalPlays,
      tracksWithPlays: Number(row.tracks_with_plays) || 0,
    })
    stats.daysCount++
    stats.totalPlays += totalPlays
  }

  const trackRows = await query<CabinetSeriesRow & {
    title: string
    author: string
    plays: string | number
  }>(
    `SELECT d.platform_key, s.comparison_id, c.track_name AS title, c.artist_name AS author,
            SUM(d.plays) AS plays
     FROM music_platform_track_daily_plays d
     ${scope}
     GROUP BY d.platform_key, s.comparison_id, m.cabinet_track_id, c.track_name, c.artist_name
     ORDER BY plays DESC`,
    params
  )
  for (const row of trackRows) {
    const stats = target(row)
    stats.totalTracksInFile++
    const plays = Number(row.plays)
    if (plays > 0) stats.topTracks.push({ title: row.title, author: row.author, plays })
  }

  const countryRows = await query<CabinetSeriesRow & {
    stat_date: string
    country: string
    plays: string | number
  }>(
    `SELECT d.platform_key, s.comparison_id, d.stat_date, d.country, SUM(d.plays) AS plays
     FROM music_platform_track_daily_plays_by_country d
     ${scope}
     GROUP BY d.platform_key, s.comparison_id, d.stat_date, d.country
     ORDER BY d.stat_date, d.country`,
    params
  )
  for (const row of countryRows) {
    target(row).countryStatsByDate.push({
      date: row.stat_date,
      country: row.country,
      plays: Number(row.plays) || 0,
    })
  }
  return result()
}

export async function getMusicStatsForCabinetUser(
  platformKey: MusicPlatformKey,
  cabinetUserEmail: string,
  filters?: CabinetStatsFilters
): Promise<MusicStatsResponse> {
  const { chart } = await getCabinetMusicStatsSeries(cabinetUserEmail, [platformKey], filters)
  return chart[0]!
}

export async function importMusicStatsFileToDb(args: {
  fileBuffer: Buffer
  fileName: string
  platformKey: MusicPlatformKey
}) {
  const rawText = args.fileBuffer.toString("utf8")
  const parsed = JSON.parse(rawText) as MusicStatsFile
  const fileHash = createHash("sha256").update(rawText, "utf8").digest("hex")
  return importMusicStatsParsedToDb({
    fileName: args.fileName,
    platformKey: args.platformKey,
    parsed,
    fileHash,
  })
}

export async function importMusicStatsRawTextToDb(args: {
  rawText: string
  fileName: string
  platformKey: MusicPlatformKey
}) {
  const parsed = JSON.parse(args.rawText) as MusicStatsFile
  const fileHash = createHash("sha256").update(args.rawText, "utf8").digest("hex")
  return importMusicStatsParsedToDb({
    fileName: args.fileName,
    platformKey: args.platformKey,
    parsed,
    fileHash,
  })
}

export async function importMusicStatsParsedToDb(args: {
  fileName: string
  platformKey: MusicPlatformKey
  parsed: MusicStatsFile
  fileHash?: string
}) {
  const fileHash =
    args.fileHash ?? createHash("sha256").update(JSON.stringify(args.parsed), "utf8").digest("hex")

  const computed = computeStatsFromMusicData(args.parsed)
  const nowIso = new Date().toISOString()

  const platformLabel = args.parsed.platform ?? MUSIC_PLATFORM_LABELS[args.platformKey]

  const COUNTRY_KEY_SEP = "\x1f"

  const trackMeta = new Map<string, { title: string; author: string }>()
  const trackDatePlays = new Map<string, number>()
  const trackDateCountryPlays = new Map<string, number>()
  const statDates = new Set<string>()

  for (const track of args.parsed.tracks ?? []) {
    const title = track.title?.trim() || "Без названия"
    const author = track.author?.trim() || "Неизвестный исполнитель"
    const trackKey = (track.trackId?.trim() || "").length > 0 ? track.trackId!.trim() : `${author}__${title}`

    trackMeta.set(trackKey, { title, author })

    for (const point of track.points ?? []) {
      if (!point?.date) continue

      const dateIso = parseRuOrIsoDateToIso(String(point.date))
      if (!dateIso) continue

      const countNum = typeof point.count === "number" ? point.count : Number(point.count)
      if (!Number.isFinite(countNum) || countNum <= 0) continue

      statDates.add(dateIso)
      const key = `${trackKey}::${dateIso}`
      trackDatePlays.set(key, (trackDatePlays.get(key) ?? 0) + countNum)

      const rawCountry = typeof point.country === "string" ? point.country.trim() : ""
      const country = rawCountry.length > 0 ? rawCountry : "Unknown"
      const ckey = `${trackKey}${COUNTRY_KEY_SEP}${dateIso}${COUNTRY_KEY_SEP}${country}`
      trackDateCountryPlays.set(ckey, (trackDateCountryPlays.get(ckey) ?? 0) + countNum)
    }
  }

  const dates = [...statDates.values()].sort()
  if (dates.length === 0) {
    await withTransaction(async (client) => {
      const existing = await clientQuery<{ id: string }>(
        client,
        "SELECT id FROM music_stat_imports WHERE platform_key = ? AND file_hash = ?",
        [args.platformKey, fileHash]
      )
      if (existing.length === 0) {
        await clientExecute(
          client,
          `
        INSERT INTO music_stat_imports (
          id,
          platform_key,
          platform_label,
          file_name,
          file_hash,
          source,
          exported_at,
          total_rows,
          total_tracks_in_file,
          total_plays,
          days_count,
          created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
          [
            randomUUID(),
            args.platformKey,
            platformLabel,
            args.fileName,
            fileHash,
            args.parsed.source ?? null,
            args.parsed.exportedAt ?? null,
            computed.totalRows,
            computed.totalTracksInFile,
            computed.totalPlays,
            computed.daysCount,
            nowIso,
          ]
        )
      }
    })
    return await getMusicStatsByPlatformKey(args.platformKey)
  }

  const placeholders = dates.map(() => "?").join(",")

  await withTransaction(async (client) => {
    const existing = await clientQuery<{ id: string }>(
      client,
      "SELECT id FROM music_stat_imports WHERE platform_key = ? AND file_hash = ?",
      [args.platformKey, fileHash]
    )
    if (existing.length === 0) {
      await clientExecute(
        client,
        `
        INSERT INTO music_stat_imports (
          id,
          platform_key,
          platform_label,
          file_name,
          file_hash,
          source,
          exported_at,
          total_rows,
          total_tracks_in_file,
          total_plays,
          days_count,
          created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          randomUUID(),
          args.platformKey,
          platformLabel,
          args.fileName,
          fileHash,
          args.parsed.source ?? null,
          args.parsed.exportedAt ?? null,
          computed.totalRows,
          computed.totalTracksInFile,
          computed.totalPlays,
          computed.daysCount,
          nowIso,
        ]
      )
    }

    for (const [trackKey, meta] of trackMeta.entries()) {
      await clientExecute(
        client,
        `
        INSERT INTO music_platform_tracks (platform_key, track_key, title, author)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(platform_key, track_key) DO UPDATE SET
          title = EXCLUDED.title,
          author = EXCLUDED.author
      `,
        [args.platformKey, trackKey, meta.title, meta.author]
      )
    }

    for (const [key, plays] of trackDatePlays.entries()) {
      const lastIdx = key.lastIndexOf("::")
      const trackKey = lastIdx >= 0 ? key.slice(0, lastIdx) : key
      const statDate = lastIdx >= 0 ? key.slice(lastIdx + 2) : ""
      if (!statDate) continue
      await clientExecute(
        client,
        `
        INSERT INTO music_platform_track_daily_plays (platform_key, track_key, stat_date, plays)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(platform_key, track_key, stat_date) DO UPDATE SET
          plays = EXCLUDED.plays
      `,
        [args.platformKey, trackKey, statDate, plays]
      )
    }

    for (const [ckey, plays] of trackDateCountryPlays.entries()) {
      const parts = ckey.split(COUNTRY_KEY_SEP)
      if (parts.length !== 3) continue
      const [tk, statDate, country] = parts as [string, string, string]
      if (!tk || !statDate || !country) continue
      await clientExecute(
        client,
        `
        INSERT INTO music_platform_track_daily_plays_by_country (platform_key, track_key, stat_date, country, plays)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(platform_key, track_key, stat_date, country) DO UPDATE SET
          plays = EXCLUDED.plays
      `,
        [args.platformKey, tk, statDate, country, plays]
      )
    }

    await clientExecute(
      client,
      `
        INSERT INTO music_platform_daily_stats (platform_key, stat_date, total_plays, tracks_with_plays)
        SELECT
          d.platform_key,
          d.stat_date,
          SUM(d.plays) AS total_plays,
          COUNT(*) AS tracks_with_plays
        FROM music_platform_track_daily_plays d
        WHERE d.platform_key = ?
          AND d.stat_date IN (${placeholders})
        GROUP BY d.platform_key, d.stat_date
        ON CONFLICT(platform_key, stat_date) DO UPDATE SET
          total_plays = EXCLUDED.total_plays,
          tracks_with_plays = EXCLUDED.tracks_with_plays
      `,
      [args.platformKey, ...dates]
    )

    await clientExecute(client, `DELETE FROM music_platform_top_tracks WHERE platform_key = ?`, [
      args.platformKey,
    ])

    await clientExecute(
      client,
      `
        INSERT INTO music_platform_top_tracks (platform_key, track_key, title, author, plays)
        SELECT
          d.platform_key,
          d.track_key,
          t.title,
          t.author,
          SUM(d.plays) AS plays
        FROM music_platform_track_daily_plays d
        JOIN music_platform_tracks t
          ON t.platform_key = d.platform_key AND t.track_key = d.track_key
        WHERE d.platform_key = ?
        GROUP BY d.track_key, d.platform_key, t.title, t.author
        ORDER BY SUM(d.plays) DESC
        LIMIT 10
      `,
      [args.platformKey]
    )

    await rebuildCabinetMusicTrackMapForPlatformWithClient(client, args.platformKey, nowIso)
  })

  rebuiltCabinetTrackMapPlatforms.add(args.platformKey)

  return await getMusicStatsByPlatformKey(args.platformKey)
}

export type MusicArtistAlias = {
  userId: string
  alias: string
  createdAt: string
}

export async function listMusicArtistAliases(userId?: string | null): Promise<MusicArtistAlias[]> {
  const email = userId?.trim()
  if (email) {
    const rows = await query<{ user_id: string; alias: string; created_at: string }>(
      `
        SELECT user_id, alias, created_at
        FROM music_artist_aliases
        WHERE LOWER(user_id) = LOWER(?)
        ORDER BY alias ASC
      `,
      [email]
    )
    return rows.map((r) => ({
      userId: r.user_id,
      alias: r.alias,
      createdAt: r.created_at,
    }))
  }
  const rows = await query<{ user_id: string; alias: string; created_at: string }>(
    `
      SELECT user_id, alias, created_at
      FROM music_artist_aliases
      ORDER BY user_id ASC, alias ASC
      LIMIT 500
    `
  )
  return rows.map((r) => ({
    userId: r.user_id,
    alias: r.alias,
    createdAt: r.created_at,
  }))
}

export async function upsertMusicArtistAlias(args: {
  userId: string
  alias: string
}): Promise<MusicArtistAlias> {
  const userId = args.userId.trim().toLowerCase()
  const alias = args.alias.trim()
  if (!userId || !alias) throw new Error("missing_required_fields")
  if (alias.length > 200) throw new Error("alias_too_long")
  const nowIso = new Date().toISOString()
  await execute(
    `
      INSERT INTO music_artist_aliases (user_id, alias, created_at)
      VALUES (?, ?, ?)
      ON CONFLICT (user_id, alias) DO NOTHING
    `,
    [userId, alias, nowIso]
  )
  const row = await queryOne<{ user_id: string; alias: string; created_at: string }>(
    `
      SELECT user_id, alias, created_at
      FROM music_artist_aliases
      WHERE user_id = ? AND alias = ?
    `,
    [userId, alias]
  )
  if (!row) throw new Error("alias_upsert_failed")
  return { userId: row.user_id, alias: row.alias, createdAt: row.created_at }
}

export async function deleteMusicArtistAlias(args: {
  userId: string
  alias: string
}): Promise<boolean> {
  const userId = args.userId.trim().toLowerCase()
  const alias = args.alias.trim()
  if (!userId || !alias) throw new Error("missing_required_fields")
  const changes = await execute(
    `DELETE FROM music_artist_aliases WHERE user_id = ? AND alias = ?`,
    [userId, alias]
  )
  return changes > 0
}

/** Пересобрать map по всем площадкам, у которых есть треки в импорте. */
export async function rebuildAllCabinetMusicTrackMaps(): Promise<{ platforms: MusicPlatformKey[] }> {
  const rows = await query<{ platform_key: string }>(
    `SELECT DISTINCT platform_key FROM music_platform_tracks ORDER BY platform_key`
  )
  const platforms: MusicPlatformKey[] = []
  for (const row of rows) {
    const key = row.platform_key as MusicPlatformKey
    if (!(key in MUSIC_PLATFORM_LABELS)) continue
    await rebuildCabinetMusicTrackMapForPlatform(key)
    platforms.push(key)
  }
  return { platforms }
}

export * from "./music-stats-shared"
