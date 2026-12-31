import { fromBufferPromise } from "yauzl"

export const MAX_REPORT_BYTES = 50 * 1024 * 1024
const MAX_EXPANDED_BYTES = 256 * 1024 * 1024
const MAX_ENTRIES = 4096
const MAX_CELLS = 4_000_000

class ReportLimitError extends Error {}

// Проверяем распакованный объём потоково, до создания таблицы в памяти.
// Нельзя возвращать часть финансового отчёта, даже если итог уже найден.
async function checkWorkbook(buffer: Buffer) {
  if (buffer.length > MAX_REPORT_BYTES) throw new ReportLimitError("Размер отчёта превышает 50 МБ")
  const zip = await fromBufferPromise(buffer, { validateEntrySizes: true })
  try {
    let remaining = MAX_EXPANDED_BYTES
    let hasTypes = false
    let hasWorkbook = false
    if (zip.entryCount > MAX_ENTRIES) throw new ReportLimitError("Слишком много файлов внутри XLSX")
    for await (const entry of zip.eachEntry()) {
      if (entry.uncompressedSize > remaining) throw new ReportLimitError("Объём распакованного XLSX превышает 256 МБ")
      if (entry.fileName === "[Content_Types].xml") hasTypes = true
      if (entry.fileName === "xl/workbook.xml") hasWorkbook = true
      const stream = await zip.openReadStreamPromise(entry)
      for await (const chunk of stream) {
        remaining -= chunk.length
        if (remaining < 0) throw new ReportLimitError("Объём распакованного XLSX превышает 256 МБ")
      }
    }
    if (!hasTypes || !hasWorkbook) throw new Error("Missing workbook")
  } finally {
    zip.close()
  }
}

export async function readReportWorkbook(buffer: Buffer, format: "values" | "display") {
  try {
    await checkWorkbook(buffer)
    const XLSX = await import("xlsx")
    const book = XLSX.read(buffer, {
      type: "buffer",
      sheets: 0,
      cellDates: format === "values",
      cellNF: format === "display",
      cellHTML: false,
      cellFormula: false,
      nodim: true,
    })
    const sheet = book.Sheets[book.SheetNames[0]]
    const ref = sheet?.["!ref"]
    if (ref) {
      const { s, e } = XLSX.utils.decode_range(ref)
      const cells = (e.r - s.r + 1) * (e.c - s.c + 1)
      if (!Number.isSafeInteger(cells) || cells < 1 || cells > MAX_CELLS) {
        throw new ReportLimitError("Диапазон отчёта превышает 4 млн ячеек. Разделите таблицу на несколько файлов")
      }
      if (format === "display") {
        // Формат вида m/d/yy двусмысленен. Берём календарный день из числа Excel
        // с учётом эпохи книги и сохраняем форматирование остальных полей.
        const date1904 = !!book.Workbook?.WBProps?.date1904
        for (const key in sheet) {
          if (key.startsWith("!")) continue
          const cell = sheet[key]
          if (cell.t === "n" && cell.z && XLSX.SSF.is_date(cell.z)) {
            cell.w = XLSX.SSF.format("yyyy-mm-dd", cell.v, { date1904 })
          }
        }
      }
    }
    return { XLSX, sheet, multipleSheets: book.SheetNames.length > 1 }
  } catch (error) {
    if (error instanceof ReportLimitError) throw error
    throw new Error("Не удалось прочитать XLSX. Проверьте формат файла и сохраните его без пароля", { cause: error })
  }
}
