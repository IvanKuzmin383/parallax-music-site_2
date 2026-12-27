import type { MusicPlatformKey } from "@/lib/music-platform"
import { MUSIC_PLATFORM_LABELS } from "@/lib/music-platform"
import {
  CABINET_MUSIC_STATS_COMPARE_MAX_TRACKS,
  type MusicStatsResponse,
  type TopTrack,
} from "@/lib/music-stats-shared"
import { getCabinetMusicStatsSeries, getCabinetMusicStatsTopTracks } from "@/lib/music-stats"

export { CABINET_MUSIC_STATS_COMPARE_MAX_TRACKS }

const PLATFORM_SET = new Set<string>(Object.keys(MUSIC_PLATFORM_LABELS))

export function parseMusicPlatformKeysList(raw: string | null): MusicPlatformKey[] {
  if (!raw?.trim()) return []
  const keys: MusicPlatformKey[] = []
  for (const part of raw.split(",")) {
    const k = part.trim() as MusicPlatformKey
    if (PLATFORM_SET.has(k) && !keys.includes(k)) keys.push(k)
  }
  return keys
}

export type CabinetMusicStatsBatchResult = {
  chart: MusicStatsResponse[]
  topTracks: TopTrack[]
  compare: Array<{ trackId: string; platforms: MusicStatsResponse[] }>
}

/**
 * Четыре общие выборки для всех графиков и одна для рейтинга за период.
 */
export async function getMusicStatsBatchForCabinetUser(
  cabinetUserEmail: string,
  options: {
    platformKeys: MusicPlatformKey[]
    chartTrackIds?: string[] | null
    compareTrackIds?: string[]
    dateFrom?: string | null
    dateTo?: string | null
  }
): Promise<CabinetMusicStatsBatchResult> {
  const platformKeys = options.platformKeys.filter((k) => PLATFORM_SET.has(k))
  const chartFilter =
    options.chartTrackIds && options.chartTrackIds.length > 0 ? options.chartTrackIds : null
  const compareIds = (options.compareTrackIds ?? [])
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, CABINET_MUSIC_STATS_COMPARE_MAX_TRACKS)

  const { chart, compare } = await getCabinetMusicStatsSeries(
    cabinetUserEmail, platformKeys, { trackIds: chartFilter }, compareIds
  )

  const topTracks = await getCabinetMusicStatsTopTracks({
    cabinetUserEmail,
    platformKeys,
    filters: { trackIds: chartFilter },
    dateFrom: options.dateFrom,
    dateTo: options.dateTo,
  })

  return { chart, topTracks, compare }
}
