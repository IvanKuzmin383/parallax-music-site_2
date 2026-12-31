import { MAX_REPORT_BYTES } from "@/lib/report-workbook"
import { readFile } from "node:fs/promises"
import { NextRequest, NextResponse } from "next/server"
import { getAdminToken, verifySession } from "@/lib/auth"
import { inspectReport, loadReportRecipients } from "@/lib/streaming-report-match"
import { saveStreamingReportPreview } from "@/lib/streaming-report-bulk-preview"
import {
  MultipartRequestError,
  parseMultipartRequestStream,
} from "@/lib/node-streaming-multipart"

const ALLOWED_EXT = new Set(["csv", "xlsx"])

export async function POST(request: NextRequest) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const multipart = await parseMultipartRequestStream(request, {
      maxFiles: 50,
      strictFileWrites: true,
      maxFields: 4,
      maxFileSizeBytes: MAX_REPORT_BYTES,
      maxFieldSizeBytes: 8 * 1024,
    })

    try {
      const files = [...multipart.getFiles("files"), ...multipart.getFiles("file")].filter(Boolean)

      if (files.length === 0) {
        return NextResponse.json({ error: "Файлы не предоставлены" }, { status: 400 })
      }

      const recipients = await loadReportRecipients()
      const items = []
      for (const file of files) {
        const fileName = file.originalFilename
        try {
          if (!ALLOWED_EXT.has((fileName.split(".").pop() ?? "").toLowerCase())) {
            throw new Error("Допустимы только .csv и .xlsx")
          }
          const buffer = await readFile(file.tempFilePath)
          const { parsed, match } = await inspectReport(buffer, fileName, recipients)
          const warnings = [...match.warnings]
          if (match.matchStatus !== "conflict" && parsed.amountRub == null) {
            warnings.push("Не удалось однозначно определить итог RUB или RUR. Сверьте сумму с файлом и введите её вручную.")
          }
          const details = {
            amountRub: parsed.amountRub,
            amountUsd: parsed.amountUsd,
            amountEur: parsed.amountEur,
            rowCount: parsed.rowCount,
            artistFromFile: match.artistFromFile,
            matchStatus: match.matchStatus,
            suggestedUserId: match.suggestedUserId,
            candidateUserIds: match.candidateUserIds,
            warnings,
          }
          // Файл с конфликтом не получает идентификатор для начисления.
          const meta = match.matchStatus === "conflict" ? null
            : await saveStreamingReportPreview(file.tempFilePath, fileName, details)
          items.push({
            ...details,
            tempFileId: meta?.tempFileId ?? "",
            fileName,
            artistsFromContent: match.artistsFromContent,
            requiresManual: match.matchStatus !== "match",
            ok: true,
          })
        } catch (e) {
          const message = e instanceof Error ? e.message : "Ошибка обработки файла"
          items.push({
            tempFileId: "", fileName, artistFromFile: "", artistsFromContent: [],
            amountRub: null, amountUsd: null, amountEur: null, rowCount: 0,
            suggestedUserId: null, requiresManual: true, candidateUserIds: [],
            warnings: [message], ok: false, error: message,
          })
        }
      }

      return NextResponse.json({ items })
    } finally {
      await multipart.cleanup()
    }
  } catch (e) {
    if (e instanceof MultipartRequestError) {
      return NextResponse.json({ error: e.message }, { status: e.status })
    }
    console.error("Error in bulk report preview:", e)
    const message = e instanceof Error ? e.message : "Неизвестная ошибка"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
