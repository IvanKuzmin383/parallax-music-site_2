import { isReportAmount, parseReportAmount } from "./streaming-report-amount"

export type ParsedStreamingReportFile = {
  amountRub: number | null
  amountUsd: number | null
  amountEur: number | null
  rowCount: number
  /** Primary artist for display/match (most frequent in "Исполнитель"). */
  primaryArtist: string | null
  /** Unique artist names from content, frequency-desc. */
  artistsFromContent: string[]
  /** Для автоматического выбора кабинета нужны читаемые имена во всех строках. */
  artistDataIncomplete: boolean
}

type Cell = string | number | Date | boolean
type Currency = "amountRub" | "amountUsd" | "amountEur"
const TOTAL_MARKER = /\b(RUR|RUB|USD|EUR)\s*:/i
const TOTAL_START = /^(?:(?:итого|всего|итог|total)\s*:?\s*)?(?:RUR|RUB|USD|EUR)\s*:/i

// В строке с записью трека часть названия или псевдонима не является итогом.
function isTotalRow(row: Cell[]): boolean {
  const index = row.findIndex(cell => String(cell).trim())
  const first = row[index]
  if (typeof first !== "string") return false
  if (TOTAL_START.test(first.trim())) return true
  // «Итого» и Total могут быть названием трека. Проверяем ещё и валюту.
  if (!/^(?:итого|всего|итог|total)\s*:?$/i.test(first.trim())) return false
  const next = row.slice(index + 1).find(cell => String(cell).trim())
  return typeof next === "string" && TOTAL_START.test(next.trim())
}

function parseTotals(rows: Cell[][]): Record<Currency, number | null> {
  const amounts: Partial<Record<Currency, number | null>> = {}
  for (const row of rows) {
    if (!isTotalRow(row)) continue
    for (const [index, cell] of row.entries()) {
      if (typeof cell !== "string" || !TOTAL_MARKER.test(cell)) continue
      // В старых выгрузках несколько итогов могут находиться в одной ячейке.
      const parts = cell.split(TOTAL_MARKER)
      for (let i = 1; i < parts.length; i += 2) {
        const currency = parts[i].toUpperCase()
        const key: Currency = currency === "USD" ? "amountUsd" : currency === "EUR" ? "amountEur" : "amountRub"
        let token: Cell = parts[i + 1].trim()
        if (i + 2 < parts.length) {
          token = token.replace(/[,;|]$/, "").trim()
        } else {
          let last = index
          if (!token) token = row[++last] ?? ""
          // RUR:,1234,56 - нельзя принимать 1234, когда дробная часть
          // могла оказаться в соседнем столбце. Просим сверить итог.
          const next = row.slice(last + 1).find((value) => String(value).trim())
          if (next !== undefined && !TOTAL_START.test(String(next).trim())) token = ""
        }
        const amount = typeof token === "number"
          ? (isReportAmount(token) ? token : null)
          : typeof token === "string" ? parseReportAmount(token) : null
        // Повторный противоречивый итог нельзя исправить выбором последней строки.
        amounts[key] = amounts[key] === undefined || amounts[key] === amount ? amount : null
      }
    }
  }
  return {
    amountRub: amounts.amountRub ?? null,
    amountUsd: amounts.amountUsd ?? null,
    amountEur: amounts.amountEur ?? null,
  }
}

async function rowsFromXlsxBuffer(buffer: Buffer) {
  let XLSX: typeof import("xlsx")
  try {
    XLSX = await import("xlsx")
  } catch {
    throw new Error(
      "Для файлов .xlsx нужен пакет xlsx. Выполните в корне проекта: pnpm install",
    )
  }
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true })
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) return { rows: [], multipleSheets: false }
  const sheet = workbook.Sheets[sheetName]
  // Формат отображения в Excel может скрывать копейки в числовой ячейке.
  const rows = XLSX.utils.sheet_to_json<Cell[]>(sheet, {
    header: 1,
    defval: "",
    raw: true,
  })
  // Суммы по-прежнему читаем с первого листа. Остальные требуют ручной сверки.
  return { rows, multipleSheets: workbook.SheetNames.length > 1 }
}

function rowsFromCsvText(text: string): string[][] {
  text = text.replace(/^\uFEFF/, "")
  const explicit = /^sep=([;,\t])\r?\n/i.exec(text)
  if (explicit) text = text.slice(explicit[0].length)
  const header = text.match(/^[^\r\n]*[;,\t][^\r\n]*/m)?.[0].replace(/"(?:[^"]|"")*"/g, "") ?? ""
  const delimiter = explicit?.[1] ?? (header.includes("\t") ? "\t" : header.includes(";") || TOTAL_MARKER.test(header) ? ";" : ",")
  const rows: string[][] = []
  let row: string[] = []
  let start = 0
  let quoted = false
  // Запятые в итогах старого CSV могут быть десятичными даже без кавычек.
  // Учитываем кавычки и переносы строк, чтобы не принять часть названия за итог.
  for (let end = 0; end <= text.length; end++) {
    const ch = text[end]
    if (ch === '"' && (quoted || end === start)) {
      if (quoted && text[end + 1] === '"') end++
      else quoted = !quoted
      continue
    }
    if (quoted || (ch !== delimiter && ch !== "\r" && ch !== "\n" && end !== text.length)) continue
    let field = text.slice(start, end)
    if (ch === "," && row.length === 0 && /\d/.test(text[end - 1]) && /\d/.test(text[end + 1]) && TOTAL_START.test(field.trim())) {
      continue
    }
    if (field.startsWith('"')) {
      if (!field.endsWith('"')) throw new Error("Проверьте кавычки в CSV")
      field = field.slice(1, -1).replaceAll('""', '"')
    }
    row.push(field)
    if (ch !== delimiter) {
      rows.push(row)
      row = []
      if (ch === "\r" && text[end + 1] === "\n") end++
    }
    start = end + 1
  }
  if (quoted) throw new Error("Проверьте кавычки в CSV")
  return rows
}

// Только явно названные колонки. «ID исполнителя» или «Страна исполнителя» не содержат псевдоним.
const ARTIST_HEADERS = new Set([
  "исполнитель", "исполнители", "исполнитель трека", "основной исполнитель", "имя исполнителя",
  "артист", "артисты", "имя артиста", "основной артист", "артист трека",
  "artist", "artists", "artist(s)", "artist name", "track artist", "primary artist", "main artist",
])
const FEATURE_HEADERS = new Set([
  "feat", "feat.", "ft", "ft.", "featuring", "featured artist", "featured artists",
  "фит", "соисполнитель", "приглашённый артист", "приглашенный артист",
])
const MISSING_ARTIST = /^(?:[-?]+|n\/?a|unknown(?: artist)?|неизвестный исполнитель|не указан|нет данных)$/i

function extractArtistsFromRows(rows: Cell[][]) {
  const headerIdx = rows.slice(0, 20).findIndex(row =>
    row.some(cell => ARTIST_HEADERS.has(normalizeArtistKey(String(cell)))),
  )
  if (headerIdx < 0) {
    const rowCount = rows.filter(row => /^RU[-A-Z0-9]/i.test(String(row[0])) && !TOTAL_MARKER.test(String(row[0]))).length
    return { rowCount, artistsFromContent: [], artistDataIncomplete: true }
  }
  const header = rows[headerIdx].map(cell => normalizeArtistKey(String(cell)))
  const columns = header.flatMap((label, index) =>
    ARTIST_HEADERS.has(label) || FEATURE_HEADERS.has(label) ? [{ index, guest: FEATURE_HEADERS.has(label) }] : [],
  )
  let artistDataIncomplete = columns.filter(column => !column.guest).length !== 1
  let rowCount = 0

  const counts = new Map<string, number>()
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i] ?? []
    if (!row.some(cell => String(cell).trim()) || isTotalRow(row)) continue
    rowCount++
    if (row.length !== header.length) artistDataIncomplete = true
    for (const { index, guest } of columns) {
      const cell = row[index]
      if (guest && !String(cell ?? "").trim()) continue
      if (guest) artistDataIncomplete = true
      const artist = typeof cell === "string" || typeof cell === "number" ? String(cell).trim() : ""
      if (!artist || MISSING_ARTIST.test(artist) || looksLikeMojibake(artist) || normalizeArtistKey(artist) === header[index]) {
        artistDataIncomplete = true
        continue
      }
      counts.set(artist, (counts.get(artist) ?? 0) + 1)
    }
  }

  const artistsFromContent = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ru"))
    .map(([name]) => name)
  return { rowCount, artistsFromContent, artistDataIncomplete: artistDataIncomplete || !artistsFromContent.length }
}

export async function parseStreamingReportBuffer(
  buffer: Buffer,
  fileName: string,
): Promise<ParsedStreamingReportFile> {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? ""
  const { rows, multipleSheets } = ext === "xlsx"
    ? await rowsFromXlsxBuffer(buffer)
    : { rows: ext === "csv" ? rowsFromCsvText(buffer.toString("utf8")) : [], multipleSheets: false }

  if (rows.length === 0) {
    throw new Error("Не удалось прочитать файл или неподдерживаемый формат")
  }

  const totals = parseTotals(rows)
  const { artistsFromContent, rowCount, artistDataIncomplete } = extractArtistsFromRows(rows)

  return {
    ...totals,
    rowCount,
    primaryArtist: artistsFromContent[0] ?? null,
    artistsFromContent,
    artistDataIncomplete: artistDataIncomplete || multipleSheets,
  }
}

const STREAMING_REPORT_PREFIX_RE = /^streaming-report-\d{4}q\d-(.+)$/i
const SERVICE_FILE_RE = /^(?:(?:streaming[\s_-]+)?report|отч[её]т|выгрузка)(?:[\s._()-]+(?:\d+|q[1-4]|кв(?:артал)?|\d{4}q[1-4]))*[\s._()-]*$/i

export function extractArtistNameFromReportFileName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").trim()
  const match = base.match(STREAMING_REPORT_PREFIX_RE)
  if (match) return match[1].trim()
  return SERVICE_FILE_RE.test(base) ? "" : base
}

const COLLAB_MARKERS_RE = /[,;&×\r\n]|\s+(?:x|х|и|and|\/|\+)\s+|\s+(?:(?:feat(?:uring)?|ft|фит)(?:\.|\s+)|совм(?:естно)?(?:\.|\s+)(?:\s*с\s+)?)/i

function unwrapFeaturedArtist(value: string): string {
  return value.replace(/\s*[(\[]((?:feat(?:uring)?|ft|фит|совм(?:естно)?)[. ][^)\]]+)[)\]]/gi, " $1")
}

export function splitReportArtists(value: string): string[] {
  return unwrapFeaturedArtist(value).split(COLLAB_MARKERS_RE).map(name => name.trim()).filter(Boolean)
}

export function isCollabArtistName(artist: string): boolean {
  return COLLAB_MARKERS_RE.test(unwrapFeaturedArtist(artist))
}

export function isCollabReportFileName(fileName: string): boolean {
  const artist = extractArtistNameFromReportFileName(fileName)
  return isCollabArtistName(artist)
}

export function normalizeArtistKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ")
}

/** True if string looks like UTF-8 misread as latin1 (Ð°Ñ…). */
export function looksLikeMojibake(name: string): boolean {
  return /[\u0000\uFFFD]/.test(name) || (/[ÐÑ]/.test(name) && !/[\u0400-\u04FF]/.test(name))
}
