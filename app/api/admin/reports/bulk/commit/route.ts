import { readFile } from "node:fs/promises"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAdminToken, verifySession } from "@/lib/auth"
import { getCabinetUserById } from "@/lib/cabinet-users"
import {
  cleanupStreamingReportPreview,
  getStreamingReportPreview,
} from "@/lib/streaming-report-bulk-preview"
import { createReport, getReportById } from "@/lib/streaming-reports"
import { inspectReport, loadReportRecipients } from "@/lib/streaming-report-match"
import { isReportAmount } from "@/lib/streaming-report-amount"

const commitSchema = z.object({
  items: z
    .array(
      z.object({
        tempFileId: z.string().uuid().toLowerCase(),
        userId: z.string().trim().min(1),
        amount: z.number().positive().refine(isReportAmount),
      }),
    )
    .min(1)
    .max(50),
})

// Первый запрос мог провести начисление и удалить превью до получения ответа клиентом.
async function retryResult(item: z.infer<typeof commitSchema>["items"][number], error: string) {
  const { tempFileId } = item
  const saved = await getReportById(tempFileId)
  if (!saved) return { tempFileId, ok: false, error }
  if (saved.userId !== item.userId || saved.amount !== item.amount) {
    return { tempFileId, ok: false, error: "Отчёт уже загружен с другим получателем или суммой. Проверьте список отчётов." }
  }
  return { tempFileId, ok: true, reportId: saved.id, fileName: saved.fileName }
}

export async function POST(request: NextRequest) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json()
    const parsed = commitSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Некорректные данные", details: parsed.error.flatten() },
        { status: 400 },
      )
    }

    const results: Array<{
      tempFileId: string
      ok: boolean
      reportId?: string
      fileName?: string
      error?: string
    }> = []

    const recipients = await loadReportRecipients()
    for (const item of parsed.data.items) {
      const preview = await getStreamingReportPreview(item.tempFileId)
      if (!preview) {
        results.push(await retryResult(item, "Сессия превью истекла - загрузите файл снова"))
        continue
      }

      // Превью прежней версии могло выбрать кабинет только по названию файла.
      if (preview.matchStatus !== "match" && preview.matchStatus !== "review") {
        results.push({
          tempFileId: item.tempFileId,
          ok: false,
          error: "Нет действующей проверки получателя. Загрузите файл заново.",
        })
        continue
      }

      const user = await getCabinetUserById(item.userId)
      if (!user) {
        results.push({
          tempFileId: item.tempFileId,
          ok: false,
          error: "Пользователь не найден",
        })
        continue
      }

      if (user.isDisabled) {
        results.push({
          tempFileId: item.tempFileId,
          ok: false,
          error: "Пользователь отключён",
        })
        continue
      }

      try {
        // Перепроверяем получателя по актуальным кабинетам и тем же байтам, которые сохраним.
        const buffer = await readFile(preview.tempFilePath)
        const { match } = await inspectReport(buffer, preview.originalFileName, recipients)
        if (match.matchStatus === "conflict") {
          results.push({
            tempFileId: item.tempFileId, ok: false,
            error: "Конфликт исполнителей. Исправьте название или содержимое и загрузите файл заново.",
          })
          continue
        }
        if (match.matchStatus !== preview.matchStatus ||
            (match.matchStatus === "match" &&
              (match.suggestedUserId !== preview.suggestedUserId || match.suggestedUserId !== item.userId))) {
          results.push({
            tempFileId: item.tempFileId, ok: false,
            error: "Получатель не совпадает с результатом проверки. Загрузите файл заново.",
          })
          continue
        }
        // Один UUID превью даёт один первичный ключ отчёта и одно начисление в БД.
        const report = await createReport(item.userId, item.amount, buffer, preview.originalFileName, item.tempFileId)
        await cleanupStreamingReportPreview(item.tempFileId)
        results.push({
          tempFileId: item.tempFileId,
          ok: true,
          reportId: report.id,
          fileName: report.fileName,
        })
      } catch (e) {
        const message = e instanceof Error ? e.message : "Не удалось создать отчёт"
        results.push(await retryResult(item, message))
      }
    }

    const ok = results.every((r) => r.ok)
    return NextResponse.json({ ok, results })
  } catch (e) {
    console.error("Error in bulk report commit:", e)
    const message = e instanceof Error ? e.message : "Неизвестная ошибка"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
