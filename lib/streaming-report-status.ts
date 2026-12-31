import {
  extractArtistNameFromReportFileName,
  isCollabArtistName,
  looksLikeMojibake,
  normalizeArtistKey,
  splitReportArtists,
} from "./streaming-report-parse"

export type ReportMatchStatus = "match" | "review" | "conflict"

export type ReportArtistEvidence = {
  fileName: string
  artistsFromContent?: string[]
  primaryArtistFromContent?: string | null
  artistDataIncomplete?: boolean
}

export type StreamingReportMatchResult = {
  artistFromFile: string
  artistsFromContent: string[]
  matchStatus: ReportMatchStatus
  suggestedUserId: string | null
  candidateUserIds: string[]
  warnings: string[]
}

export type ReportRecipients = ReadonlyMap<string, ReadonlySet<string>>

/** Сначала сверяем имена из двух источников. Наличие кабинета не разрешает противоречие. */
export function checkReportArtist(
  evidence: ReportArtistEvidence,
  recipients: ReportRecipients,
): StreamingReportMatchResult {
  const artistFromFile = extractArtistNameFromReportFileName(evidence.fileName)
  const fileKey = looksLikeMojibake(artistFromFile) ? "" : normalizeArtistKey(artistFromFile)
  const content = new Map<string, string>()
  let collaboration = isCollabArtistName(artistFromFile)
  let incomplete = evidence.artistDataIncomplete || !evidence.artistsFromContent?.length
  const names = evidence.artistsFromContent ?? []
  for (const raw of evidence.primaryArtistFromContent ? [...names, evidence.primaryArtistFromContent] : names) {
    const name = raw.trim()
    if (!name || looksLikeMojibake(name)) {
      incomplete = true
      continue
    }
    if (isCollabArtistName(name)) collaboration = true
    const key = normalizeArtistKey(name)
    if (!content.has(key)) content.set(key, name)
  }
  const artistsFromContent = [...content.values()]
  const common = { artistFromFile, artistsFromContent }
  const fileParts = fileKey ? splitReportArtists(artistFromFile).map(normalizeArtistKey) : []
  const contentParts = new Set(artistsFromContent.flatMap(splitReportArtists).map(normalizeArtistKey))
  if (fileParts.length && contentParts.size && !fileParts.some(key => contentParts.has(key))) {
    return {
      ...common,
      matchStatus: "conflict",
      suggestedUserId: null,
      candidateUserIds: [],
      warnings: ["Исполнитель в названии файла не совпадает с исполнителями в отчёте."],
    }
  }

  const warnings: string[] = []
  if (!fileKey) warnings.push("Не удалось определить исполнителя по названию файла.")
  if (incomplete || !content.size) warnings.push("В отчёте нет полных данных об исполнителе.")
  if (collaboration) {
    warnings.push("В названии файла или в отчёте указана коллаборация.")
  } else if (content.size > 1) {
    warnings.push("В отчёте указаны разные исполнители.")
  }

  const exact = Boolean(fileKey && content.size === 1 && content.has(fileKey))
  const ids = new Set<string>()
  for (const key of [fileKey, ...content.keys(), ...fileParts, ...contentParts]) {
    if (key) for (const id of recipients.get(key) ?? []) ids.add(id)
  }
  const candidateUserIds = [...ids]
  if (exact && !incomplete && !collaboration && ids.size === 1) {
    return { ...common, matchStatus: "match", suggestedUserId: candidateUserIds[0], candidateUserIds, warnings }
  }
  if (!ids.size && (fileKey || content.size)) warnings.push("Кабинет с таким именем артиста не найден.")
  if (exact && ids.size > 1) warnings.push("Такое имя артиста указано в нескольких кабинетах.")
  return { ...common, matchStatus: "review", suggestedUserId: null, candidateUserIds, warnings }
}
