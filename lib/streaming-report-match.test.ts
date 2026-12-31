import assert from "node:assert/strict"
import { promises as fs } from "node:fs"
import path from "node:path"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { NextRequest } from "next/server"
import * as XLSX from "xlsx"
import { POST as preview } from "../app/api/admin/reports/bulk/preview/route"
import { POST as commit } from "../app/api/admin/reports/bulk/commit/route"
import { ADMIN_SESSION_COOKIE, createSession, destroySession } from "./auth"
import { closePool, getPool, query } from "./database"
import { applyMigrations } from "./db"
import { getStreamingReportPreview } from "./streaming-report-bulk-preview"
import { checkReportArtist, type StreamingReportMatchResult } from "./streaming-report-status"
import { getReportsDir } from "./streaming-reports"

test("автоматический выбор требует согласия названия, всего отчёта и единственного кабинета", () => {
  const index = new Map([
    ["альфа", new Set(["a"])],
    ["бета", new Set(["b"])],
    ["эхо", new Set(["c", "d"])],
    ["альфа & бета", new Set(["group"])],
  ])
  const cases: [string, string[], string][] = [
    ["streaming-report-2026q4-Альфа.csv", ["Альфа", " АЛЬФА "], "match"],
    ["Альфа.csv", [], "review"],
    ["Альфа.csv", ["Альфа", ""], "review"],
    ["report.csv", ["Альфа"], "review"],
    ["Ð°Ñ.csv", ["Альфа"], "review"],
    ["Альфа.csv", ["\uFFFD"], "review"],
    ["Эхо.csv", ["Эхо"], "review"],
    ["Новый.csv", ["Новый"], "review"],
    ["Альфа.csv", ["Альфа feat. Бета"], "review"],
    ["Альфа & Бета.csv", ["Альфа & Бета"], "review"],
    ["Альфа & Бета.csv", ["Бета"], "review"],
    ["Альфа.csv", ["Бета", "Альфа"], "review"],
    ["Альфа.csv", ["Бета"], "conflict"],
    ["Новый.csv", ["Бета"], "conflict"],
    ["Эхо.csv", ["Альфа"], "conflict"],
    ["Альфа.csv", ["Альфа 2"], "conflict"],
    ["Альфа.csv", ["Бета feat. Эхо"], "conflict"],
  ]
  for (const [fileName, artistsFromContent, status] of cases) {
    const result = checkReportArtist({ fileName, artistsFromContent }, index)
    assert.equal(result.matchStatus, status, fileName + " " + artistsFromContent)
    assert.equal(result.suggestedUserId, status === "match" ? "a" : null)
    if (status !== "match") assert.ok(result.warnings.length)
  }
})

type Item = StreamingReportMatchResult & { tempFileId: string; ok: boolean; amountRub: number | null }
type Input = [string, string | Buffer]

test("массовая загрузка проверяет получателя на сервере до начисления", async t => {
  const previous = process.env
  const root = process.cwd()
  const folder = await fs.mkdtemp(path.join(root, "_tmp_test_report_match_"))
  process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated", TMPDIR: folder, TMP: folder, TEMP: folder }
  const db = await PGlite.create({ extensions: { citext } })
  const session = createSession()
  t.after(async () => {
    destroySession(session)
    await closePool()
    await db.close()
    process.env = previous
    assert.equal(path.dirname(folder), root)
    assert.ok(path.basename(folder).startsWith("_tmp_test_report_match_"))
    await fs.rm(folder, { recursive: true, force: true })
  })
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Сеть в тесте отключена") })
  const pool = getPool()
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  await applyMigrations()
  const access = t.mock.method(fs, "access", async () => { throw Object.assign(new Error("Тестовая папка"), { code: "ENOENT" }) })
  const cwd = t.mock.method(process, "cwd", () => folder)
  const reportsDir = await getReportsDir()
  cwd.mock.restore()
  access.mock.restore()
  assert.equal(reportsDir, path.join(folder, "data", "uploads", "reports"))
  await db.exec(`
    INSERT INTO cabinet_users (id, email, password_hash, created_at, artist_name, is_disabled)
    VALUES ('a','a@example.invalid','-',NOW(),'Альфа',false),
           ('b','b@example.invalid','-',NOW(),'Бета',false),
           ('c','c@example.invalid','-',NOW(),'Эхо',false),
           ('off','off@example.invalid','-',NOW(),'Альфа',true);
    INSERT INTO cabinet_user_artist_subscriptions
       (id, user_id, artist_name, subscription_name, created_at, updated_at)
    VALUES ('1','a','АЛЬФА','Pro',NOW(),NOW()), ('2','a','Эхо','Pro',NOW(),NOW()),
           ('3','b','Гамма','Pro',NOW(),NOW());
  `)
  const headers = { cookie: ADMIN_SESSION_COOKIE + "=" + session }
  const url = "https://example.invalid/api/admin/reports/bulk/"
  const csv = (artist: string) => "id;Исполнитель\n1;" + artist + "\nRUR: 12,34"
  const inspect = async (...files: Input[]): Promise<Item[]> => {
    const form = new FormData()
    for (const [name, data] of files) {
      form.append("files", new Blob([typeof data === "string" ? data : new Uint8Array(data)]), name)
    }
    const result = await preview(new NextRequest(url + "preview", { method: "POST", headers, body: form }))
    assert.equal(result.status, 200)
    return (await result.json()).items
  }
  const issue = (...items: unknown[]) => commit(new NextRequest(url + "commit", {
    method: "POST", headers, body: JSON.stringify({ items }),
  }))
  const choose = (item: Item, userId: string) => ({ tempFileId: item.tempFileId, userId, amount: 12.34 })
  const movements = () => query("SELECT user_id, royalty_delta FROM cabinet_balance_transactions ORDER BY user_id")

  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["id", "Artist"], [1, "Эхо"], ["RUB:", 12.34]]), "Royalties")
  const [green, yellow, red, collab, missing, slot] = await inspect(
    ["streaming-report-2026q4-Альфа.csv", csv("Альфа")],
    ["Эхо.xlsx", XLSX.write(book, { type: "buffer", bookType: "xlsx" })],
    ["Бета.csv", csv("Альфа")],
    ["Альфа.csv", csv("Альфа feat. Бета")],
    ["report.csv", csv("Бета")],
    ["Гамма.csv", csv("Гамма")],
  )
  await t.test("профиль и слот одного кабинета считаются один раз, тёзки требуют выбора", async () => {
    assert.equal(green.matchStatus, "match")
    assert.equal(green.suggestedUserId, "a")
    assert.equal(green.amountRub, 12.34)
    assert.equal(slot.suggestedUserId, "b")
    assert.deepEqual(yellow.candidateUserIds.sort(), ["a", "c"])
    for (const row of [yellow, collab, missing]) {
      assert.equal(row.matchStatus, "review")
      assert.equal(row.suggestedUserId, null)
      assert.ok(row.tempFileId)
    }
    assert.equal(red.matchStatus, "conflict")
    assert.equal(red.artistFromFile, "Бета")
    assert.deepEqual(red.artistsFromContent, ["Альфа"])
    assert.equal(red.tempFileId, "")
    assert.equal((await issue(choose(red, "b"))).status, 400)
    assert.equal((await issue(choose(yellow, ""))).status, 400)
    assert.deepEqual(await movements(), [])
  })

  await t.test("подмена получателя, выключенный кабинет и конфликт в сохранённом файле блокируются", async () => {
    const meta = await getStreamingReportPreview(slot.tempFileId)
    assert.ok(meta && path.dirname(meta.tempFilePath) === path.join(folder, "parallax-streaming-reports-preview"))
    await fs.writeFile(meta.tempFilePath, csv("Бета"))
    const result = await issue(
      { ...choose(green, "b"), matchStatus: "review", suggestedUserId: "b" },
      choose(yellow, "off"),
      { ...choose(slot, "b"), matchStatus: "match" },
    )
    const { results } = await result.json()
    assert.deepEqual(results.map((r: { ok: boolean }) => r.ok), [false, false, false])
    assert.match(results[2].error, /Конфликт/)
    assert.deepEqual(await query("SELECT id FROM streaming_reports"), [])
    assert.deepEqual(await movements(), [])
    assert.deepEqual(await fs.readdir(reportsDir), [])
  })

  await t.test("появившийся после проверки тёзка отменяет автоматический выбор", async () => {
    const [before] = await inspect(["Бета.csv", csv("Бета")])
    assert.equal(before.matchStatus, "match")
    await db.exec("UPDATE cabinet_users SET is_disabled=false, artist_name='Бета' WHERE id='off'")
    assert.equal((await (await issue(choose(before, "b"))).json()).ok, false)
    assert.deepEqual(await movements(), [])
    await db.exec("UPDATE cabinet_users SET is_disabled=true WHERE id='off'")
  })

  await t.test("исправленный файл проверяется заново, ручной и автоматический получатели получают только свои суммы", async () => {
    const [fixed] = await inspect(["Бета.csv", csv("Бета")])
    assert.equal(fixed.matchStatus, "match")
    const response = await issue(choose(green, "a"), choose(yellow, "c"), choose(fixed, "b"))
    assert.equal((await response.json()).ok, true)
    assert.deepEqual(await query("SELECT user_id, amount FROM streaming_reports ORDER BY user_id"),
      ["a", "b", "c"].map(user_id => ({ user_id, amount: 12.34 })))
    assert.equal((await movements()).length, 3)
    assert.deepEqual(await query("SELECT id FROM cabinet_users WHERE streaming_balance = 12.34 ORDER BY id"),
      [{ id: "a" }, { id: "b" }, { id: "c" }])
    assert.equal((await fs.readdir(reportsDir)).length, 3)
  })

  await t.test("два одновременных подтверждения одного превью дают один отчёт и одно начисление", async t => {
    const text = "title;artist\nПесня;Альфа\nИтого;Бета\nRUB: 12,34"
    const [item] = await inspect(["Альфа.csv", text])
    assert.equal(item.matchStatus, "review")
    assert.equal(item.suggestedUserId, null)
    const request = choose(item, "a")

    // Оба запроса уже прочитали одно превью. У PGlite одна сессия,
    // поэтому вторую транзакцию начинаем сразу после завершения первой.
    let bothReady!: () => void
    let firstFinished!: () => void
    const ready = new Promise<void>(resolve => { bothReady = resolve })
    const finished = new Promise<void>(resolve => { firstFinished = resolve })
    let arrivals = 0
    t.mock.method(pool, "connect", async () => {
      if (++arrivals === 1) {
        await ready
        return { query: run, release: firstFinished }
      }
      bothReady()
      await finished
      return { query: run, release() {} }
    })
    const responses = await Promise.all([issue(request), issue(request)])
    for (const response of responses) {
      const result = await response.json()
      assert.equal(result.ok, true)
      assert.equal(result.results[0].reportId, item.tempFileId)
    }
    assert.equal(arrivals, 2)
    assert.equal(await getStreamingReportPreview(item.tempFileId), null)
    assert.equal((await (await issue(request)).json()).ok, true)
    assert.equal((await (await issue(choose(item, "b"))).json()).ok, false)
    assert.equal((await (await issue({ ...request, amount: 25 })).json()).ok, false)
    const reports = await query("SELECT file_path FROM streaming_reports WHERE id=?", [item.tempFileId])
    assert.equal(reports.length, 1)
    assert.equal(await fs.readFile(reports[0].file_path, "utf8"), text)
    assert.equal((await fs.readdir(reportsDir)).length, 4)
    assert.equal((await movements()).length, 4)
    assert.deepEqual(await query("SELECT id FROM cabinet_users WHERE streaming_balance=24.68"), [{ id: "a" }])
  })
})
