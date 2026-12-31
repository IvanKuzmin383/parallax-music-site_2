import assert from "node:assert/strict"
import test from "node:test"
import * as XLSX from "xlsx"
import { parsePublickaExcelBuffer } from "./publicka"
import { parseStreamingReportBuffer } from "./streaming-report-parse"

const table = [
  ["Email", "Трек", "Артист", "Дата", "Город", "Прослушивания"],
  ["Artist@example.invalid", "Весна", "Дуэт", "31.12.2026", "Казань", 37],
]

function workbook() {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(table), "Данные")
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Не учитывать"]]), "Примечания")
  return XLSX.write(book, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer
}

test("Музыка для бизнеса - XLSX и CSV сохраняют дату и прослушивания первого листа", async () => {
  const expected = {
    rows: [{ email: "artist@example.invalid", title: "Весна", artist: "Дуэт", date: "2026-12-31", city: "Казань", plays: 37 }],
    warnings: [],
  }
  const csv = Buffer.from(table.map(row => row.join(";")).join("\r\n"))
  assert.deepEqual(await parsePublickaExcelBuffer(workbook(), "data.xlsx"), expected)
  assert.deepEqual(await parsePublickaExcelBuffer(csv, "data.csv"), expected)
})

test("Дата в числовой ячейке Excel сохраняет день и месяц независимо от отображения", async () => {
  for (const [z, date1904] of [["m/d/yy", false], ["dd.mm.yy", false], ["m/d/yyyy", false], ["m/d/yy", true]] as const) {
    const book = XLSX.utils.book_new()
    book.Workbook = { WBProps: { date1904 } }
    const sheet = XLSX.utils.aoa_to_sheet(table)
    sheet.D2 = { t: "n", v: Date.UTC(2026, 3, 5) / 86_400_000 + (date1904 ? 24107 : 25569), z }
    XLSX.utils.book_append_sheet(book, sheet, "Данные")
    const data = XLSX.write(book, { type: "buffer", bookType: "xlsx" })
    const parsed = await parsePublickaExcelBuffer(data, "data.xlsx")
    assert.equal(parsed.rows[0]?.date, "2026-04-05", z)
    assert.deepEqual(parsed.warnings, [])
  }
})

test("Оба импорта отклоняют повреждённый или переименованный XLSX без частичного результата", async () => {
  const bytes = workbook()
  for (const data of [bytes.subarray(0, bytes.length - 32), Buffer.from("Артист;RUB\nДуэт;120")]) {
    await assert.rejects(parsePublickaExcelBuffer(data, "data.xlsx"), /прочитать XLSX/)
    await assert.rejects(parseStreamingReportBuffer(data, "data.xlsx"), /прочитать XLSX/)
  }
})
