"use client"

import { useCallback, useMemo, useRef, useState } from "react"
import { Upload, Loader2, AlertCircle, CheckCircle2, Ban } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { parseReportAmount, reportPreviewRub } from "@/lib/streaming-report-amount"
import type { ReportMatchStatus, StreamingReportMatchResult } from "@/lib/streaming-report-status"

export type BulkUploadCabinetUser = {
  id: string
  email: string
  artistName: string | null
  isDisabled?: boolean
}

type PreviewItemResponse = Omit<StreamingReportMatchResult, "matchStatus"> & {
  tempFileId: string
  fileName: string
  amountRub: number | null
  amountUsd: number | null
  amountEur: number | null
  rowCount: number
  matchStatus?: ReportMatchStatus
  ok: boolean
  error?: string
}

type BulkRow = PreviewItemResponse & {
  userId: string
  amount: string
}

const checks = {
  match: { label: "Совпадение", icon: CheckCircle2, color: "text-green-700 dark:text-green-400" },
  review: { label: "Требуется проверка", icon: AlertCircle, color: "text-amber-700 dark:text-amber-400" },
  conflict: { label: "Конфликт", icon: Ban, color: "text-red-700 dark:text-red-400" },
} satisfies Record<ReportMatchStatus, { label: string; icon: typeof CheckCircle2; color: string }>

function artistSortKey(user: BulkUploadCabinetUser): string {
  const name = user.artistName?.trim()
  if (name) return name.toLocaleLowerCase("ru-RU")
  return `\uFFFF${user.email.toLowerCase()}`
}

function artistOptionLabel(user: BulkUploadCabinetUser): string {
  const name = user.artistName?.trim()
  return name ? `${name} · ${user.email}` : `Без имени артиста · ${user.email}`
}

function previewToRow(item: PreviewItemResponse): BulkRow {
  const { matchStatus } = item
  const readyForChoice = matchStatus === "review" || (matchStatus === "match" && Boolean(item.suggestedUserId))
  const checked = item.ok && (matchStatus === "conflict" || (Boolean(item.tempFileId) && readyForChoice))
  return {
    ...item,
    ok: checked,
    error: checked ? undefined : item.error || "Проверка недоступна. Загрузите файл заново.",
    userId: checked && matchStatus === "match" ? item.suggestedUserId ?? "" : "",
    amount: reportPreviewRub(item.amountRub),
  }
}

type AdminReportsBulkUploadProps = {
  users: BulkUploadCabinetUser[]
  onCommitted: () => void
}

export function AdminReportsBulkUpload({ users, onCommitted }: AdminReportsBulkUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [commitLoading, setCommitLoading] = useState(false)
  const [rows, setRows] = useState<BulkRow[]>([])

  const usersSorted = useMemo(
    () =>
      users.filter((u) => !u.isDisabled).sort((a, b) => {
        const c = artistSortKey(a).localeCompare(artistSortKey(b), "ru-RU")
        return c !== 0 ? c : a.email.localeCompare(b.email, "ru-RU")
      }),
    [users],
  )
  const usersById = useMemo(() => new Map(usersSorted.map((user) => [user.id, user])), [usersSorted])
  const busy = previewLoading || commitLoading

  const processFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => {
      const ext = f.name.split(".").pop()?.toLowerCase()
      return ext === "csv" || ext === "xlsx"
    })

    if (files.length === 0) {
      toast.error("Выберите файлы .csv или .xlsx")
      return
    }

    if (files.length > 50) {
      toast.error("Максимум 50 файлов за раз")
      return
    }

    setPreviewLoading(true)
    try {
      const formData = new FormData()
      for (const f of files) formData.append("files", f)

      const response = await fetch("/api/admin/reports/bulk/preview", {
        method: "POST",
        body: formData,
        credentials: "include",
      })

      const data = (await response.json().catch(() => null)) as {
        items?: PreviewItemResponse[]
        error?: string
      } | null

      if (!response.ok) {
        toast.error(data?.error || "Не удалось обработать файлы")
        return
      }

      const newRows = (data?.items ?? []).map(previewToRow)
      setRows((prev) => {
        const byName = new Map(prev.map((r) => [r.fileName.toLowerCase(), r]))
        for (const row of newRows) {
          byName.set(row.fileName.toLowerCase(), row)
        }
        return Array.from(byName.values())
      })

      const failed = newRows.filter((r) => !r.ok).length
      const conflicts = newRows.filter((r) => r.ok && r.matchStatus === "conflict").length
      if (failed || conflicts) {
        toast.warning(`Файлов: ${newRows.length}. Конфликтов: ${conflicts}. Ошибок: ${failed}`)
      } else {
        toast.success(`Добавлено в таблицу: ${newRows.length}`)
      }
    } catch (e) {
      console.error(e)
      toast.error("Ошибка загрузки")
    } finally {
      setPreviewLoading(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }, [])

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragOver(false)
      if (e.dataTransfer.files.length) void processFiles(e.dataTransfer.files)
    },
    [processFiles],
  )

  const updateRow = (tempFileId: string, patch: Partial<BulkRow>) => {
    setRows((prev) => prev.map((r) => (r.tempFileId === tempFileId ? { ...r, ...patch } : r)))
  }

  const readyRows = rows.flatMap((r) => {
    if (!r.ok || !r.tempFileId || (r.matchStatus !== "match" && r.matchStatus !== "review")) return []
    if (!usersById.has(r.userId) || (r.matchStatus === "match" && r.userId !== r.suggestedUserId)) return []
    const amount = parseReportAmount(r.amount)
    if (amount === null || amount <= 0) return []
    return [{ tempFileId: r.tempFileId, userId: r.userId, amount }]
  })

  const totalReadyRub = readyRows.reduce((sum, r) => sum + r.amount, 0)

  const handleCommit = async () => {
    if (!readyRows.length || busy) return

    setCommitLoading(true)
    try {
      const response = await fetch("/api/admin/reports/bulk/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ items: readyRows }),
      })

      const data = (await response.json().catch(() => null)) as {
        ok?: boolean
        results?: Array<{ tempFileId: string; ok: boolean; error?: string }>
        error?: string
      } | null

      if (!response.ok) {
        toast.error(data?.error || "Не удалось загрузить отчёты")
        return
      }

      const results = new Map(data?.results?.map((result) => [result.tempFileId, result]))
      const submitted = new Set(readyRows.map((row) => row.tempFileId))
      const saved = readyRows.filter((row) => results.get(row.tempFileId)?.ok).length
      // Оставляем на экране только непринятые и ещё не отправленные строки.
      setRows((current) => current.flatMap((row) => {
        if (!submitted.has(row.tempFileId)) return [row]
        const result = results.get(row.tempFileId)
        if (result?.ok) return []
        return [{ ...row, ok: false, error: result?.error || "Результат не подтверждён. Проверьте список отчётов." }]
      }))
      if (saved > 0) onCommitted()
      if (saved < readyRows.length) {
        toast.error(`Ошибок: ${readyRows.length - saved}. Успешно: ${saved}`)
      } else {
        toast.success(`Загружено отчётов: ${saved}`)
      }
    } catch (e) {
      console.error(e)
      toast.error("Ошибка при загрузке в кабинеты")
    } finally {
      setCommitLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <div
        role="button"
        aria-disabled={busy}
        tabIndex={busy ? -1 : 0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click()
        }}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        onClick={() => fileInputRef.current?.click()}
        className={cn(
          "border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition-colors",
          dragOver ? "border-primary bg-primary/5" : "border-muted-foreground/30 hover:border-primary/50",
          busy && "pointer-events-none opacity-60",
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.xlsx"
          multiple
          disabled={busy}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void processFiles(e.target.files)
          }}
        />
        {previewLoading ? (
          <Loader2 className="h-10 w-10 mx-auto animate-spin text-muted-foreground" />
        ) : (
          <Upload className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
        )}
        <p className="font-medium">Перетащите файлы отчётов сюда</p>
        <p className="text-sm text-muted-foreground mt-1">
          или нажмите для выбора · .csv и .xlsx · до 50 файлов
        </p>
      </div>

      {rows.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              Файлов: {rows.length} · готово к загрузке: {readyRows.length}
              {readyRows.length > 0 ? (
                <> · сумма RUB: {totalReadyRub.toLocaleString("ru-RU", { minimumFractionDigits: 2 })}</>
              ) : null}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => setRows([])} disabled={busy}>
                Очистить
              </Button>
              <Button type="button" onClick={() => void handleCommit()} disabled={!readyRows.length || busy}>
                {commitLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Загрузка…
                  </>
                ) : (
                  `Загрузить в кабинеты (${readyRows.length})`
                )}
              </Button>
            </div>
          </div>

          {rows.length !== readyRows.length && (
            <p className="text-sm text-muted-foreground">
              В кабинеты попадут только готовые отчёты. Остальные останутся в таблице для проверки.
            </p>
          )}

          <div className="border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Файл и артисты</TableHead>
                  <TableHead>Проверка</TableHead>
                  <TableHead>Получатель</TableHead>
                  <TableHead className="text-right">Сумма RUB</TableHead>
                  <TableHead className="text-right">Строк</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const check = row.ok && row.matchStatus ? checks[row.matchStatus] : null
                  const blocked = !check || row.matchStatus === "conflict"
                  const recipient = usersById.get(row.userId)
                  const amountMissing = (parseReportAmount(row.amount) ?? 0) <= 0
                  const candidates = new Set(row.candidateUserIds)
                  const options = row.matchStatus === "review" && candidates.size > 0
                    ? [...usersSorted.filter((u) => candidates.has(u.id)), ...usersSorted.filter((u) => !candidates.has(u.id))]
                    : usersSorted

                  return (
                    <TableRow key={row.tempFileId || row.fileName} className={blocked ? "bg-destructive/5" : undefined}>
                      <TableCell className="min-w-[180px] max-w-[260px] whitespace-normal [overflow-wrap:anywhere]">
                        <p className="font-medium">{row.fileName}</p>
                        {row.ok && (
                          <div className="mt-1 space-y-0.5 text-xs">
                            <p><span className="text-muted-foreground">В названии файла</span> · {row.artistFromFile || "Нет данных"}</p>
                            <p><span className="text-muted-foreground">В отчёте</span> · {row.artistsFromContent?.join(" · ") || "Нет данных"}</p>
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="min-w-[205px] max-w-[260px] whitespace-normal [overflow-wrap:anywhere]">
                        {check ? (
                          <span className={cn("inline-flex items-center gap-1 font-medium", check.color)}>
                            <check.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {check.label}
                          </span>
                        ) : (
                          <span className="text-destructive">{row.error || "Ошибка обработки файла"}</span>
                        )}
                        {row.ok && row.warnings?.length > 0 && (
                          <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
                            {row.warnings.map((w) => <li key={w}>{w}</li>)}
                          </ul>
                        )}
                        {blocked && (
                          <Button
                            type="button"
                            variant="link"
                            className="block h-auto p-0 mt-1 text-xs"
                            onClick={() => setRows((current) => current.filter((entry) => entry.fileName !== row.fileName))}
                            disabled={busy}
                          >
                            Убрать из списка
                          </Button>
                        )}
                      </TableCell>
                      <TableCell className="min-w-[240px] max-w-[320px] whitespace-normal [overflow-wrap:anywhere]">
                        {blocked ? (
                          <p className="text-sm text-muted-foreground">
                            {row.ok ? "Начисление заблокировано. Исправьте имя файла или содержимое и загрузите отчёт заново." : "-"}
                          </p>
                        ) : row.matchStatus === "match" ? (
                          recipient ? artistOptionLabel(recipient) : <span className="text-destructive">Кабинет недоступен. Обновите список пользователей.</span>
                        ) : (
                          <Select
                            value={recipient?.id ?? ""}
                            onValueChange={(v) => updateRow(row.tempFileId, { userId: v })}
                            disabled={commitLoading}
                          >
                            <SelectTrigger
                              className="w-full max-w-[300px] data-[size=default]:h-auto min-h-9 *:data-[slot=select-value]:line-clamp-none text-left"
                              aria-label={`Получатель для ${row.fileName}`}
                            >
                              <SelectValue placeholder="Выберите получателя" />
                            </SelectTrigger>
                            <SelectContent className="max-h-[min(20rem,60vh)]">
                              {options.map((user) => (
                                <SelectItem key={user.id} value={user.id}>
                                  <span className="whitespace-normal [overflow-wrap:anywhere]">{artistOptionLabel(user)}</span>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                        {recipient && !blocked && row.matchStatus === "review" && (
                          <Button
                            type="button"
                            variant="link"
                            className="mt-1 h-auto p-0 text-xs"
                            disabled={commitLoading}
                            onClick={() => updateRow(row.tempFileId, { userId: "" })}
                          >
                            Сбросить выбор
                          </Button>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {row.ok ? (
                          <Input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Сумма отчёта в рублях для ${row.fileName}`}
                            aria-invalid={Boolean(row.amount) && amountMissing}
                            className="w-28 ml-auto text-right"
                            value={row.amount}
                            onChange={(e) => updateRow(row.tempFileId, { amount: e.target.value })}
                            disabled={blocked || commitLoading}
                          />
                        ) : (
                          "-"
                        )}
                        {!blocked && amountMissing && (
                          <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Укажите сумму</p>
                        )}
                        {row.ok && (row.amountUsd != null || row.amountEur != null) ? (
                          <p className="text-xs text-muted-foreground mt-1">
                            {row.amountUsd != null ? `USD ${row.amountUsd}` : ""}
                            {row.amountUsd != null && row.amountEur != null ? " · " : ""}
                            {row.amountEur != null ? `EUR ${row.amountEur}` : ""}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{row.ok ? row.rowCount : "-"}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
    </div>
  )
}
