import assert from "node:assert/strict"
import test from "node:test"
import * as XLSX from "xlsx"
import { parseReportAmount, reportPreviewRub } from "./streaming-report-amount"
import {
  extractArtistNameFromReportFileName, isCollabArtistName, looksLikeMojibake,
  parseStreamingReportBuffer, splitReportArtists,
} from "./streaming-report-parse"

const csv = (text: string) => parseStreamingReportBuffer(Buffer.from(text), "report.csv")

test("имя артиста в названии файла отделяется от служебного префикса и периода", () => {
  for (const name of ["report.csv", "Report (1).xlsx", "выгрузка_2026-09-01.csv", "отчёт 4 квартал 2026.xlsx",
    "streaming-report.csv", "streaming-report-2026q4.csv", "streaming-report-2026q4-.csv"]) {
    assert.equal(extractArtistNameFromReportFileName(name), "", name)
  }
  assert.equal(extractArtistNameFromReportFileName("streaming-report-2026q4-Альфа-2.xlsx"), "Альфа-2")
  assert.equal(extractArtistNameFromReportFileName("streaming-report-2026q4-123.xlsx"), "123")
  assert.equal(extractArtistNameFromReportFileName("К. А. и Ко.csv"), "К. А. и Ко")
  assert.equal(extractArtistNameFromReportFileName("Report Band.csv"), "Report Band")
  assert.ok(looksLikeMojibake("Альф\uFFFD"))
})

test("маркеры совместного исполнения одинаково распознаются в имени файла и отчёте", () => {
  for (const join of [", ", "; ", " & ", "&", " x ", " Х ", " × ", " ft. ", " feat ", " feat.", " featuring ", " совм. с ", " / ", " и "]) {
    const name = "Альфа" + join + "Бета"
    assert.ok(isCollabArtistName(name), name)
    assert.deepEqual(splitReportArtists(name), ["Альфа", "Бета"], name)
  }
  assert.deepEqual(splitReportArtists("Альфа (feat. Бета) & Гамма"), ["Альфа", "Бета", "Гамма"])
  for (const solo of ["Хамелеон", "Alpha-X", "Daft Punk", "AC/DC"]) {
    assert.equal(isCollabArtistName(solo), false)
    assert.deepEqual(splitReportArtists(solo), [solo])
  }
})

test("артист извлекается даже при пустом первом столбце, итог и пустые строки пропускаются", async () => {
  for (const header of ["Исполнитель", "АРТИСТ", "Имя  артиста", "Artist", "Artist name", "Track Artist"]) {
    const parsed = await csv("id;" + header + ";трек\n;Альфа;Песня\n;;\n;Бета;Сингл\nИтого;RUB: 12.50")
    assert.deepEqual(parsed.artistsFromContent, ["Альфа", "Бета"])
    assert.equal(parsed.artistDataIncomplete, false)
    assert.equal(parsed.rowCount, 2)
    assert.equal(parsed.amountRub, 12.5)
  }
})

test("пропуски, сомнительные колонки и повреждение кодировки исключают автовыбор кабинета", async () => {
  for (const content of [
    "id;ID исполнителя\n1;123", "id;трек\n1;Альфа", "id;artist\nИтого;RUB: 5",
    "id;artist\n1;Альфа\n2;", "artist;track\nАльфа;Один\n;Два", "id;artist\n1;Альфа\n2;N/A",
    "id;artist\n1;Альфа\n2;\uFFFD", "id;artist\n1;Альфа\n2;Ð°Ñ", "id;artist\n1;Альфа;Бета",
    "id;artist;Artist Name\n1;Альфа;Бета", "id;artist;feat.\n1;Альфа;Бета",
  ]) {
    assert.equal((await csv(content)).artistDataIncomplete, true, content)
  }
  assert.deepEqual((await csv("id;artist\n1;Альфа\n2;\uFFFD")).artistsFromContent, ["Альфа"])
  assert.deepEqual((await csv("id;ID исполнителя\n1;123")).artistsFromContent, [])
  for (const header of ["feat.", "ft", "Featured Artist", "Соисполнитель"]) {
    const report = await csv("id;artist;" + header + "\n1;Альфа;Бета")
    assert.deepEqual(report.artistsFromContent, ["Альфа", "Бета"])
    assert.equal(report.artistDataIncomplete, true)
  }
  assert.equal((await csv("id;artist;feat.\n1;Альфа;")).artistDataIncomplete, false)
})

test("XLSX с незаполненным номером строки, пропуском исполнителя или несколькими листами", async () => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["id", "Артист"], ["", "Альфа"], ["RUB:", 5]]), "Первый")
  const read = () => parseStreamingReportBuffer(XLSX.write(book, { type: "buffer", bookType: "xlsx" }), "Альфа.xlsx")
  const solo = await read()
  assert.deepEqual(solo.artistsFromContent, ["Альфа"])
  assert.equal(solo.artistDataIncomplete, false)
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Artist"], ["Бета"]]), "Второй")
  const multi = await read()
  assert.equal(multi.artistDataIncomplete, true)
  assert.equal(multi.amountRub, 5)
  const incomplete = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(incomplete, XLSX.utils.aoa_to_sheet([["id", "Artist"], [1, "Альфа"], [2, ""]]), "Лист")
  const raw = XLSX.write(incomplete, { type: "buffer", bookType: "xlsx" })
  assert.equal((await parseStreamingReportBuffer(raw, "Альфа.xlsx")).artistDataIncomplete, true)
})

test("итоги российского CSV сохраняют копейки, разделители тысяч и валюты", async () => {
  for (const raw of ["1234,56", "1 234,56", "1\u00a0234,56", "1\u202f234.56", "1,234.56", "1.234,56"]) {
    const report = await csv("id;artist\n1;Alpha\nRUR: " + raw + "\nUSD: 0,0012\nEUR: 10.02")
    assert.equal(report.amountRub, 1234.56, raw)
    assert.equal(report.amountUsd, 0.0012)
    assert.equal(report.amountEur, 10.02)
    assert.equal(report.rowCount, 1)
    assert.equal(report.primaryArtist, "Alpha")
  }
})

test("CSV с запятыми, кавычками, переносами и итогом RUB", async () => {
  const report = await csv(
    '\uFEFF"id","Исполнитель","title"\r\n1,"A, ""B""","первая\nвторая"\r\n"RUB: 1 234,56","USD: 15.58",EUR: 2.00'
  )
  assert.equal(report.amountRub, 1234.56)
  assert.equal(report.amountUsd, 15.58)
  assert.equal(report.amountEur, 2)
  assert.equal(report.rowCount, 1)
  assert.equal(report.primaryArtist, 'A, "B"')
  assert.equal((await csv("id,artist\n1,Alpha\nRUR: 1234,56")).amountRub, 1234.56)
  await assert.rejects(csv('id,artist\n1,"Alpha\nRUR: 5.65'), /кавычки/)
})

test("несколько валют в одной ячейке и в отдельных ячейках", async () => {
  const totals = await csv('sep=;\nid;artist\n1;"A;B"\n"Итого RUR: 1 234,56; USD: 1.10; EUR: 0,50"')
  assert.equal(totals.amountRub, 1234.56)
  assert.equal(totals.amountUsd, 1.1)
  assert.equal(totals.amountEur, 0.5)
  assert.equal(totals.primaryArtist, "A;B")
  assert.equal((await csv("RUB:;345,67;USD:;4.50")).amountRub, 345.67)
  assert.equal((await csv("USD: 42.00\nEUR: 11.23")).amountRub, null)
})

test("название трека не подменяет итог, до таблицы может быть заголовок отчёта", async () => {
  const text = "Отчёт за квартал\nid;artist;title\n1;Alpha;RUB: 500"
  assert.equal((await csv(text)).amountRub, null)
  const report = await csv(text + "\nИтого;RUB: 30,21;USD: 0.32")
  assert.equal(report.amountRub, 30.21)
  assert.equal(report.rowCount, 1)
  assert.equal(report.primaryArtist, "Alpha")
  assert.equal((await csv("RUR: 123,руб")).amountRub, null)
})

test("название трека Итого или Total не скрывает второго исполнителя", async () => {
  for (const title of ["Итого", "Total", "Всего:", "Итог"]) {
    const report = await csv("title;artist\nПесня;Альфа\n" + title + ";Бета\nИтого;RUB: 500")
    assert.deepEqual(report.artistsFromContent, ["Альфа", "Бета"])
    assert.equal(report.rowCount, 2)
    assert.equal(report.amountRub, 500)
  }
})

test("лишний столбец после суммы требует сверки, код валюты в названии не склеивает столбцы", async () => {
  const rows = "id,title,count,artist\n1,RUR: 12,34,Alpha\n"
  const ambiguous = await csv(rows + "RUR:,1234,56")
  assert.equal(ambiguous.amountRub, null)
  assert.equal(reportPreviewRub(ambiguous.amountRub), "")
  assert.equal(ambiguous.primaryArtist, "Alpha")
  assert.equal(ambiguous.rowCount, 1)
  assert.equal((await csv(rows + 'RUR:,"1234,56"')).amountRub, 1234.56)
  assert.equal((await csv(rows + "RUR:,1234.56,USD:,12.34")).amountRub, 1234.56)
  assert.equal((await csv(rows + "RUR: 10\nRUR:,1234,56")).amountRub, null)
  assert.equal((await csv("id;artist\n1;Alpha\nRUR:;1234;56")).amountRub, null)
})

test("неоднозначный, повреждённый или противоречивый итог не попадает в начисление", async () => {
  for (const raw of ["1,234", "1.234", "10 00,56", "-34,15", "12.5x", "15,20,10", "1e3", "100\nRUB: 101"]) {
    const report = await csv("id;artist\n1;Alpha\nRUR: " + raw)
    assert.equal(report.amountRub, null, raw)
    assert.equal(reportPreviewRub(report.amountRub), "")
  }
  assert.equal((await csv("RUR: 100\nRUB: 100.00")).amountRub, 100)
  assert.equal((await csv("RUR: 100\nRUB: ?\nRUR: 100")).amountRub, null)
})

test("итог XLSX берётся из исходной числовой ячейки или из полного текста", async () => {
  const book = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet([
    ["id", "Исполнитель"],
    ["1", "Альфа"],
    ["RUB:", 1234.56],
    ["USD: 1 234,56"],
    ["EUR:", 0.1234],
  ])
  sheet.B3.z = "#,##0"
  XLSX.utils.book_append_sheet(book, sheet, "Выплаты")
  const file = XLSX.write(book, { type: "buffer", bookType: "xlsx" })
  const report = await parseStreamingReportBuffer(file, "report.xlsx")
  assert.equal(report.amountRub, 1234.56)
  assert.equal(report.amountUsd, 1234.56)
  assert.equal(report.amountEur, 0.1234)
  assert.equal(report.rowCount, 1)
  assert.equal(report.primaryArtist, "Альфа")
})

test("ввод в формах отчётов проверяет всю сумму, превью округляет рубли до копеек", () => {
  assert.equal(parseReportAmount(" 1 234,56 "), 1234.56)
  assert.equal(parseReportAmount("1,234,567.89"), 1234567.89)
  assert.equal(parseReportAmount("1.234.567,89"), 1234567.89)
  assert.equal(parseReportAmount("0"), 0)
  assert.equal(reportPreviewRub(1.005), "1.01")
  assert.equal(reportPreviewRub(1234.56789), "1234.57")
  for (const raw of ["", "  ", "0xAA", "Infinity", "0,00.9", "2.5 руб", "1e3", "999999999999999999", "-1"]) {
    assert.equal(parseReportAmount(raw), null, raw)
  }
})
