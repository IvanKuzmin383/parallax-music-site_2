import { promises as fs } from "fs"
import path from "path"
import crypto from "crypto"
import { clientQuery, normalizePgTimestamptz, query, queryOne, withTransaction, clientExecute } from "./database"
import { postRoyaltyChange, RoyaltyConflict } from "./royalty-balance"
import { copyFileToPathAtomic, writeMultipartFileToPathAtomic } from "./node-atomic-upload"
import { getUploadsBasePath } from "./tracks"

export interface StreamingReport {
  id: string
  userId: string
  amount: number
  filePath: string
  fileName: string
  createdAt: string
  updatedAt: string
}

interface StreamingReportRow {
  id: string
  user_id: string
  amount: number
  file_path: string
  file_name: string
  created_at: string
  updated_at: string
}

function rowToReport(row: StreamingReportRow): StreamingReport {
  return {
    id: row.id,
    userId: row.user_id,
    amount: row.amount,
    filePath: row.file_path,
    fileName: row.file_name,
    createdAt: normalizePgTimestamptz(row.created_at),
    updatedAt: normalizePgTimestamptz(row.updated_at),
  }
}

export async function getReportsDir(): Promise<string> {
  const uploadsBase = await getUploadsBasePath()
  const dir = path.join(uploadsBase, "reports")
  try {
    await fs.access(dir)
  } catch {
    await fs.mkdir(dir, { recursive: true })
  }
  return dir
}

export async function getAllReports(): Promise<StreamingReport[]> {
  const rows = await query<StreamingReportRow>("SELECT * FROM streaming_reports")
  return rows.map(rowToReport)
}

export async function getReportsByUserId(userId: string): Promise<StreamingReport[]> {
  const rows = await query<StreamingReportRow>(
    "SELECT * FROM streaming_reports WHERE user_id = ?",
    [userId]
  )
  return rows.map(rowToReport)
}

export async function getReportById(id: string): Promise<StreamingReport | null> {
  const row = await queryOne<StreamingReportRow>("SELECT * FROM streaming_reports WHERE id = ?", [
    id,
  ])
  return row ? rowToReport(row) : null
}

async function insertReportAndCreditBalance(
  reportId: string,
  userId: string,
  amount: number,
  reportFilePath: string,
  fileName: string,
  now: string
): Promise<void> {
  await withTransaction(async (client) => {
    const inserted = await clientExecute(
      client,
      `
      INSERT INTO streaming_reports (id, user_id, amount, file_path, file_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO NOTHING
    `,
      [reportId, userId, amount, reportFilePath, fileName, now, now]
    )
    if (!inserted) throw new RoyaltyConflict("Этот отчёт уже загружен")
    await postRoyaltyChange(client, userId, 0, amount, "royalty_credit", `report:${reportId}`, "Начисление по отчёту")
  })
}

export async function createReport(
  userId: string,
  amount: number,
  fileBuffer: Buffer,
  fileName: string,
  reportId: string = crypto.randomUUID()
): Promise<StreamingReport> {
  const reportsDir = await getReportsDir()
  const fileExt = path.extname(fileName)
  // Конкурирующие запросы одного превью не должны перезаписать файл победителя.
  const reportFileName = `${crypto.randomUUID()}${fileExt}`
  const reportFilePath = path.join(reportsDir, reportFileName)

  await fs.writeFile(reportFilePath, fileBuffer, { flag: "wx" })

  const now = new Date().toISOString()
  try {
    await insertReportAndCreditBalance(reportId, userId, amount, reportFilePath, fileName, now)
  } catch (error) {
    // Удаляем только свою копию при известном откате, сохраняя файл при неясном результате COMMIT.
    if (error instanceof RoyaltyConflict) await fs.unlink(reportFilePath)
    throw error
  }

  const report: StreamingReport = {
    id: reportId,
    userId,
    amount,
    filePath: reportFilePath,
    fileName,
    createdAt: now,
    updatedAt: now,
  }

  if (process.env.NODE_ENV === "development") {
    console.log("[streaming-reports] Created report", {
      id: report.id,
      userId: report.userId,
      amount: report.amount,
    })
  }

  return report
}

export async function createReportFromFile(
  userId: string,
  amount: number,
  file: File,
  fileName?: string
): Promise<StreamingReport> {
  const reportsDir = await getReportsDir()
  const reportId = crypto.randomUUID()
  const originalName = fileName ?? file.name
  const fileExt = path.extname(originalName)
  const reportFileName = `${reportId}${fileExt}`
  const reportFilePath = path.join(reportsDir, reportFileName)

  await writeMultipartFileToPathAtomic(file, reportFilePath)

  const now = new Date().toISOString()
  await insertReportAndCreditBalance(
    reportId,
    userId,
    amount,
    reportFilePath,
    originalName,
    now
  )

  return {
    id: reportId,
    userId,
    amount,
    filePath: reportFilePath,
    fileName: originalName,
    createdAt: now,
    updatedAt: now,
  }
}

export async function createReportFromTempFile(
  userId: string,
  amount: number,
  tempFilePath: string,
  fileName: string
): Promise<StreamingReport> {
  const reportsDir = await getReportsDir()
  const reportId = crypto.randomUUID()
  const originalName = fileName
  const fileExt = path.extname(originalName)
  const reportFileName = `${reportId}${fileExt}`
  const reportFilePath = path.join(reportsDir, reportFileName)

  await copyFileToPathAtomic(tempFilePath, reportFilePath)

  const now = new Date().toISOString()
  await insertReportAndCreditBalance(
    reportId,
    userId,
    amount,
    reportFilePath,
    originalName,
    now
  )

  return {
    id: reportId,
    userId,
    amount,
    filePath: reportFilePath,
    fileName: originalName,
    createdAt: now,
    updatedAt: now,
  }
}

function checkReportVersion(report: StreamingReport, expected?: string) {
  if (expected !== undefined && expected !== report.updatedAt) {
    throw new RoyaltyConflict("Отчёт уже изменён. Обновите список и проверьте сумму")
  }
}

export async function updateReport(
  id: string,
  partial: Partial<Pick<StreamingReport, "amount" | "fileName">>,
  expectedUpdatedAt?: string
): Promise<StreamingReport | null> {
  return withTransaction(async (client) => {
    const [row] = await clientQuery<StreamingReportRow>(
      client, "SELECT * FROM streaming_reports WHERE id = ? FOR UPDATE", [id]
    )
    if (!row) return null
    const report = rowToReport(row)
    const amount = partial.amount ?? report.amount
    const fileName = partial.fileName ?? report.fileName
    if (report.amount === amount && report.fileName === fileName) return report
    checkReportVersion(report, expectedUpdatedAt)

    // Версия меняется и при нескольких правках за миллисекунду.
    const now = new Date(Math.max(Date.now(), Date.parse(report.updatedAt) + 1)).toISOString()
    await postRoyaltyChange(
      client, report.userId, report.amount, amount, "admin_adjustment",
      `report:${id}:${report.updatedAt}`, "Корректировка отчёта"
    )
    const [updated] = await clientQuery<StreamingReportRow>(
      client,
      "UPDATE streaming_reports SET amount = ?, file_name = ?, updated_at = ? WHERE id = ? RETURNING *",
      [amount, fileName, now, id]
    )
    if (!updated) throw new RoyaltyConflict("Не удалось сохранить отчёт")
    return rowToReport(updated)
  })
}

export async function deleteReport(id: string, expectedUpdatedAt?: string): Promise<boolean> {
  const report = await withTransaction(async (client) => {
    const [row] = await clientQuery<StreamingReportRow>(
      client, "SELECT * FROM streaming_reports WHERE id = ? FOR UPDATE", [id]
    )
    if (!row) return null
    const current = rowToReport(row)
    checkReportVersion(current, expectedUpdatedAt)
    await postRoyaltyChange(
      client, current.userId, current.amount, 0, "admin_adjustment", `report-delete:${id}`, "Сторно отчёта"
    )
    if (await clientExecute(client, "DELETE FROM streaming_reports WHERE id = ?", [id]) !== 1) {
      throw new RoyaltyConflict("Не удалось удалить отчёт")
    }
    return current
  })
  if (!report) return false

  // Удаляем файл только после COMMIT. При ошибке очистки нельзя повторно списывать роялти.
  try {
    const shared = await queryOne("SELECT 1 FROM streaming_reports WHERE file_path = ? LIMIT 1", [report.filePath])
    if (!shared) await fs.unlink(report.filePath)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== "ENOENT") console.error("[streaming-reports] report cleanup required", { id, code })
  }
  return true
}
