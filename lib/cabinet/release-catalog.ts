import { normalizeArtistForPolicy } from "@/lib/artist-name-normalize"
import { query, queryOne } from "@/lib/database"
import type { ReleaseStatus, ReleaseKind } from "@/lib/releases"
import { CABINET_ALBUM_LINK } from "@/lib/albums"
import { SMARTLINK_SLUG_REGEX } from "@/lib/smartlink-track-visibility"
import { parsePlatformLinks } from "@/lib/tracks"
import {
  isDraftLikeStatus, mapAlbumTracksToRelease, mapReleaseEntityToView, mapTrackToRelease,
  RELEASE_STATUS_LABELS, TRACK_STATUS_PRIORITY, type CardTrack,
} from "./adapters/map-track-to-release"
import { LEGACY_TRACK_CONDITION } from "./release-detail"
import {
  CATALOG_PAGE_SIZE, SUGGESTION_LIMIT, emptyStatusCounts, type ArtistCount, type CatalogPage,
} from "./release-library"
import { matchesReleaseFilter, RELEASE_FILTERS } from "./release-status-filter"
import type { ReleaseView } from "./types"

type CatalogRow = {
  source: "release" | "album" | "track"
  id: string
  kind: ReleaseKind
  title: string
  artist: string
  release_date: string | null
  status: ReleaseStatus
  wizard_step: number | null
  cover_id: string | null
  upc: string | null
  analysis?: string | null
  album_slug?: string | null
  tracks?: (Omit<CardTrack, "platformLinks"> & { links?: string })[]
}

type Group = { artist: string; status: string; n: number; in_scope: boolean; matched: number }

// В локалях PostgreSQL без поддержки кириллицы lower() может менять только ASCII.
function folded(expression: string) {
  return `lower(translate(${expression}, 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'))`
}

// Сначала объединяем записи мастера и старые загрузки. У альбома без releases одна
// карточка, даже если его треки оказались бы на разных страницах. Ни обложки, ни
// названия треков современных релизов для простого подсчёта проектов читать не надо.
function catalogRows(search: boolean) {
  return `WITH config AS (
    SELECT lower(?::text) AS owner, ?::jsonb AS priority
  ), legacy AS (
    SELECT nullif(t.album_id, '') AS album_id, coalesce(nullif(t.album_id, ''), t.id) AS id,
      (array_agg(t.id ORDER BY t.track_order, t.created_at, t.id))[1] AS first_id,
      (array_agg(t.status ORDER BY (config.priority ->> t.status)::int NULLS LAST,
        t.track_order, t.created_at, t.id))[1] AS status,
      max(t.updated_at) AS updated_at,
      ${search ? "string_agg(concat_ws(' ', t.track_name, t.artist_name, t.upc), ' ')" : "NULL::text"} AS keywords
    FROM tracks t CROSS JOIN config
    WHERE lower(t.user_id) = config.owner AND ${LEGACY_TRACK_CONDITION}
    GROUP BY nullif(t.album_id, ''), coalesce(nullif(t.album_id, ''), t.id)
  ), cards AS (
    SELECT 'release' AS source, r.id, r.kind, r.album_id,
      coalesce(nullif(r.title, ''), CASE r.kind WHEN 'album' THEN 'Альбом (черновик)' ELSE 'Релиз (черновик)' END) AS title,
      coalesce(nullif(trim(r.artist_name), ''), '-') AS artist, r.release_date, r.status, r.wizard_step,
      CASE WHEN r.cover_path <> '' THEN r.id END AS cover_id, r.upc, r.updated_at,
      ${search ? "names.keywords" : "NULL::text"} AS keywords
    FROM releases r CROSS JOIN config
    ${search ? `LEFT JOIN (
      SELECT t.release_id, string_agg(concat_ws(' ', t.track_name, t.artist_name, t.upc), ' ') AS keywords
      FROM tracks t CROSS JOIN config
      WHERE lower(t.user_id) = config.owner AND t.release_id IS NOT NULL GROUP BY t.release_id
    ) names ON names.release_id = r.id` : ""}
    WHERE lower(r.user_id) = config.owner
    UNION ALL
    SELECT CASE WHEN l.album_id IS NULL THEN 'track' ELSE 'album' END, l.id,
      CASE WHEN l.album_id IS NULL THEN 'single' ELSE 'album' END, l.album_id,
      CASE WHEN l.album_id IS NULL THEN t.track_name
        ELSE coalesce(nullif(trim(a.title), ''), nullif(trim(t.track_name), ''), 'Альбом') END,
      coalesce(nullif(trim(a.artist_name), ''), nullif(trim(t.artist_name), ''), '-'),
      coalesce(a.release_date, t.release_date), l.status, NULL::int,
      CASE WHEN t.cover_path <> '' THEN t.id END, t.upc, greatest(l.updated_at, a.updated_at), l.keywords
    FROM legacy l CROSS JOIN config
    JOIN tracks t ON t.id = l.first_id AND lower(t.user_id) = config.owner
    LEFT JOIN albums a ON a.id = l.album_id AND lower(a.user_id) = config.owner
  )`
}

function compactView(row: CatalogRow): ReleaseView {
  const draft = row.source === "release" && isDraftLikeStatus(row.status)
  return {
    id: row.id, title: row.title, artist: row.artist,
    status: RELEASE_STATUS_LABELS[row.status] ?? row.status, releaseStatus: row.status,
    releaseDate: row.release_date ?? undefined, wizardStep: row.wizard_step ?? undefined,
    format: row.kind, kind: draft ? "draft" : row.kind === "album" ? "album" : "track",
    coverUrl: !row.cover_id ? undefined : row.source === "release"
      ? `/api/cabinet/releases/${row.id}/cover`
      : `/api/cabinet/uploads/cover/${row.cover_id}`,
  }
}

function pageView(row: CatalogRow): ReleaseView {
  const tracks = (row.tracks ?? []).map(({ links, ...track }) => ({
    ...track, platformLinks: parsePlatformLinks(links ?? null),
  }))
  if (row.source === "track") return mapTrackToRelease(tracks[0])
  const meta = { title: row.title, artistName: row.artist, releaseDate: row.release_date ?? undefined }
  const view = row.source === "album" ? mapAlbumTracksToRelease(row.id, tracks, meta) : mapReleaseEntityToView({
    ...meta, id: row.id, status: row.status, kind: row.kind, wizardStep: row.wizard_step ?? 1,
    upc: row.upc ?? undefined, coverPath: row.cover_id ?? "", aiAnalysisText: row.analysis,
  }, tracks)
  if (!view.publicSmartlinkSlug && row.album_slug && SMARTLINK_SLUG_REGEX.test(row.album_slug)) {
    view.publicSmartlinkSlug = row.album_slug
  }
  return view
}

function artistCounts(groups: { artist: string; n: number; matched?: number }[], filtered = false): ArtistCount[] {
  const map = new Map<string, ArtistCount>()
  for (const group of groups) {
    const name = group.artist
    const count = filtered ? group.matched : group.n
    if (!count || (!filtered && name === "-")) continue
    const key = normalizeArtistForPolicy(name)
    const previous = map.get(key)
    if (previous) previous.count += count
    else map.set(key, { name, count })
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "ru"))
}

// Та же классификация, что у карточек, включая два статуса площадок и отзыв.
const statusFilters = Object.entries(RELEASE_STATUS_LABELS).map(([raw, status]) => ({
  raw,
  filter: RELEASE_FILTERS.find(({ key }) => key !== "all" && matchesReleaseFilter({
    kind: isDraftLikeStatus(raw) ? "draft" : "track",
    releaseStatus: raw, status,
  }, key))?.key,
}))

// Подробности и тексты разбора нужны только для реально запрошенной страницы.
// Дополнительная проверка владельца обязательна и для треков с совпавшим release_id.
const cardDetails = `
  (SELECT a.smartlink_slug FROM albums a
    WHERE a.id = p.album_id AND lower(a.user_id) = config.owner AND ${CABINET_ALBUM_LINK}) AS album_slug,
  (SELECT r.ai_analysis_text FROM releases r
    WHERE p.source = 'release' AND r.id = p.id AND lower(r.user_id) = config.owner) AS analysis,
  (SELECT json_agg(json_strip_nulls(json_build_object(
    'id', t.id, 'releaseId', t.release_id, 'albumId', t.album_id, 'trackOrder', t.track_order,
    'trackName', t.track_name, 'artistName', t.artist_name, 'status', t.status,
    'releaseDate', t.release_date, 'upc', t.upc, 'coverPath', t.cover_path,
    'moderationNote', t.moderation_note, 'smartlinkSlug', t.smartlink_slug,
    'smartlinkPublic', t.smartlink_public, 'links', t.platform_links,
    'aiAnalysisText', CASE WHEN p.source <> 'release' THEN t.ai_analysis_text END
  )) ORDER BY t.track_order, t.created_at, t.id)
  FROM tracks t WHERE lower(t.user_id) = config.owner AND (
    (p.source = 'release' AND t.release_id = p.id) OR
    (p.source = 'track' AND t.id = p.id) OR
    (p.source = 'album' AND t.album_id = p.id AND ${LEGACY_TRACK_CONDITION})
  )) AS tracks`

// Для черновика без назначенного дня используем дату последнего изменения.
const sortDay = "coalesce(nullif(release_date, ''), to_char(updated_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD'))"

export async function getReleaseCatalog(owner: string, search: URLSearchParams) {
  const view = search.get("view")
  const base = [owner, JSON.stringify(TRACK_STATUS_PRIORITY)]
  if (view === "projects" || view === "index") {
    const rows = view === "index"
      ? await query<CatalogRow>(`${catalogRows(false)}
          SELECT * FROM cards ORDER BY ${sortDay} DESC, updated_at DESC, id`, base)
      : []
    const groups = view === "index"
      ? rows.map(row => ({ artist: row.artist, n: 1 }))
      : await query<Pick<Group, "artist" | "n">>(`${catalogRows(false)}
          SELECT artist, count(*)::int AS n FROM cards GROUP BY artist`, base)
    return {
      catalogTotal: groups.reduce((sum, group) => sum + group.n, 0),
      artistCounts: artistCounts(groups), releases: rows.map(compactView),
    }
  }

  const suggest = view === "suggest"
  const pageSize = suggest ? SUGGESTION_LIMIT : CATALOG_PAGE_SIZE
  const requested = Number(search.get("page"))
  const page = !suggest && Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, 2147483647) : 1
  const artists = search.getAll("artist").map(normalizeArtistForPolicy).filter(Boolean)
  const filter = search.get("status")
  const statuses = statusFilters.filter(s => s.filter === filter).map(s => s.raw)
  const words = [...new Set((search.get("q") ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean))]
  const sort = search.get("sort")
  const order = sort === "title" ? folded("title") + " ASC"
    : sort === "oldest" ? sortDay + " ASC, updated_at ASC"
    : sortDay + " DESC, updated_at DESC"

  // Подсчёт, ограничение номера страницы и срез используют один снимок БД.
  // strpos ищет буквальные подстроки, включая символы % и _.
  const text = folded("concat_ws(' ', title, artist, upc, keywords, coalesce(?::jsonb ->> status, status))")
  const sql = `${catalogRows(words.length > 0)}, scoped AS (
    SELECT cards.*,
      ${artists.length ? folded("regexp_replace(artist, '[[:space:]]+', ' ', 'g')") + " = ANY(?::text[])" : "true"} AS in_scope,
      ${statuses.length ? "status = ANY(?::text[])" : "true"}
      ${words.length ? `AND NOT EXISTS (
        SELECT 1 FROM unnest(?::text[]) word WHERE strpos(${text}, word) = 0
      )` : ""} AS matches
    FROM cards
  ), matched AS (
    SELECT * FROM scoped WHERE in_scope AND matches
  ), selected AS (
    SELECT *, row_number() OVER (ORDER BY ${order}, id, source) AS position
    FROM matched ORDER BY ${order}, id, source LIMIT ?
    OFFSET (SELECT least(?::bigint - 1, greatest(count(*) - 1, 0) / ?) * ? FROM matched)
  )
  SELECT (SELECT json_agg(g) FROM (
    SELECT artist, status, in_scope, count(*)::int AS n,
      count(*) FILTER (WHERE in_scope AND matches)::int AS matched
    FROM scoped GROUP BY artist, status, in_scope ORDER BY artist
  ) g) AS groups,
  (SELECT json_agg(item ORDER BY item.position) FROM (
    SELECT p.id, p.source, p.kind, p.title, p.artist, p.release_date, p.status,
      p.wizard_step, p.cover_id, p.upc, p.position ${suggest ? "" : ", " + cardDetails}
    FROM selected p CROSS JOIN config
  ) item) AS items`
  const result = await queryOne<{ groups: Group[] | null; items: CatalogRow[] | null }>(sql, [
    ...base, ...(artists.length ? [artists] : []), ...(statuses.length ? [statuses] : []),
    ...(words.length ? [words, JSON.stringify(RELEASE_STATUS_LABELS)] : []),
    pageSize, page, pageSize, pageSize,
  ])
  const groups = result?.groups ?? []
  const counts = emptyStatusCounts()
  let catalogTotal = 0
  let total = 0
  for (const group of groups) {
    catalogTotal += group.n
    if (!group.in_scope) continue
    counts.all += group.n
    const key = statusFilters.find(s => s.raw === group.status)?.filter
    if (key) counts[key] += group.n
    total += group.matched
  }
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  return {
    page: Math.min(page, pageCount), pageCount, pageSize, total, counts, catalogTotal,
    artistCounts: artistCounts(groups), filteredArtistCounts: artistCounts(groups, true),
    releases: (result?.items ?? []).map(suggest ? compactView : pageView),
  } satisfies CatalogPage
}
