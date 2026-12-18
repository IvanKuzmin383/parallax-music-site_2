import countryNames from "@/data/music-stats-country-names.json"
import type { CountryPlaysByDate } from "@/lib/music-stats-shared"

export type MusicStatsCountry = {
  key: string
  code: string | null
  name: string
  value: number
  percent: number
}

const regionNames = new Intl.DisplayNames("ru", { type: "region", fallback: "none" })
const englishRegionNames = new Intl.DisplayNames("en", { type: "region", fallback: "none" })
const unknownValues = new Set(["", "unknown", "неизвестно", "zz", "xx", "n/a", "—"])

function countryKey(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase()
}

const countryCodesByName = new Map<string, string>([["uk", "GB"]])
for (const [code, iso3, ...names] of countryNames) {
  if (!code) continue
  for (const name of [code, iso3, regionNames.of(code), englishRegionNames.of(code), ...names]) {
    if (name) countryCodesByName.set(countryKey(name), code)
  }
}

export function getMusicStatsGeography(
  rows: CountryPlaysByDate[],
  startIso: string,
  endIso: string,
) {
  const grouped = new Map<string, Omit<MusicStatsCountry, "percent">>()
  let unknown = 0
  let known = 0

  for (const row of rows) {
    if (row.date < startIso || row.date > endIso || !Number.isFinite(row.plays) || row.plays <= 0) continue
    const raw = row.country.trim()
    const normalized = countryKey(raw)
    if (unknownValues.has(normalized)) {
      unknown += row.plays
      continue
    }

    const code = countryCodesByName.get(normalized) ?? (/^[a-z]{2}$/.test(normalized) ? normalized.toUpperCase() : null)
    const key = code ?? `name:${normalized}`
    const previous = grouped.get(key)
    if (previous) {
      previous.value += row.plays
    } else {
      grouped.set(key, { key, code, name: (code && regionNames.of(code)) || raw, value: row.plays })
    }
    known += row.plays
  }

  const countries = [...grouped.values()]
    .map((country) => ({ ...country, percent: (country.value / known) * 100 }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "ru"))

  return { countries, unknown, unknownPercent: unknown ? (unknown / (known + unknown)) * 100 : 0 }
}
