"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { format } from "date-fns"
import { ru } from "date-fns/locale"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/cabinet/shared/page-header"
import { StatusBadge } from "@/components/cabinet/shared/status-badge"
import { EmptyState } from "@/components/cabinet/shared/empty-state"
import { useCabinetOrders } from "@/lib/cabinet/hooks/use-cabinet-orders"
import { matchesOrderSearch, type OrderFilterKey } from "@/lib/cabinet/order-status-map"
import { ClipboardList, Download, Search } from "lucide-react"
import { Spinner } from "@/components/ui/spinner"

const FILTERS: { key: OrderFilterKey; label: string }[] = [
  { key: "all", label: "Все" },
  { key: "new", label: "Новые" },
  { key: "in_progress", label: "В работе" },
  { key: "awaiting_payment", label: "Ожидает оплаты" },
  { key: "completed", label: "Выполнено" },
  { key: "cancelled", label: "Отменено" },
]

export function OrdersPageContent() {
  const [filter, setFilter] = useState<OrderFilterKey>("all")
  const [query, setQuery] = useState("")
  const { orders, loading } = useCabinetOrders(filter)

  const filtered = useMemo(
    () => orders.filter((order) => matchesOrderSearch(order, query)),
    [orders, query],
  )

  const hasQuery = query.trim().length > 0
  const resetSearch = () => setQuery("")

  return (
    <div className="w-full max-w-none space-y-6">
      <PageHeader title="Заказы" />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              className="cabinet-filter"
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-[16rem] sm:shrink-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по заказам…"
            className="h-9 border-0 bg-muted/25 pl-9 shadow-none focus-visible:ring-0"
            aria-label="Поиск заказов"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : orders.length === 0 ? (
        <EmptyState
          title="Заказов нет"
          description="Оформите услугу в каталоге - заказ появится здесь"
          icon={ClipboardList}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Ничего не найдено"
          description={
            hasQuery
              ? "Попробуйте другой запрос или сбросьте поиск"
              : "В этом статусе заказов нет"
          }
          icon={Search}
          action={
            hasQuery ? (
              <Button type="button" variant="outline" size="sm" onClick={resetSearch}>
                Сбросить поиск
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Card className="border-0 shadow-none">
              <Table className="cabinet-table cabinet-orders-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>ID</TableHead>
                    <TableHead>Услуга</TableHead>
                    <TableHead>Категория</TableHead>
                    <TableHead>Дата</TableHead>
                    <TableHead className="text-right">Стоимость</TableHead>
                    <TableHead>Статус</TableHead>
                    <TableHead className="text-right"><span className="sr-only">Действия</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((order) => (
                    <TableRow key={order.id}>
                      <TableCell className="font-mono text-xs">{order.id.slice(0, 8)}…</TableCell>
                      <TableCell>
                        <div className="min-w-0">
                          <p className="font-medium">{order.serviceName}</p>
                          {order.trackName || (order.addonLines && order.addonLines.length > 0) ? (
                            <p className="truncate text-xs text-muted-foreground">
                              {[
                                order.trackName
                                  ? order.artistName
                                    ? `${order.trackName} · ${order.artistName}`
                                    : order.trackName
                                  : null,
                                order.addonLines?.length
                                  ? order.addonLines.length === 1
                                    ? order.addonLines[0]
                                    : `${order.addonLines[0]} +${order.addonLines.length - 1}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="capitalize">{order.category}</TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {format(new Date(order.createdAt), "d MMM yyyy", { locale: ru })}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{order.amount.toLocaleString("ru-RU")} ₽</TableCell>
                      <TableCell>
                        <StatusBadge status={order.status} />
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {order.kind === "mastering_file" && order.downloadHref ? (
                            <Button size="sm" variant="secondary" asChild>
                              <a
                                href={order.downloadHref}
                                download={order.trackName || "master.wav"}
                              >
                                <Download className="mr-1.5 h-3.5 w-3.5" />
                                Скачать
                              </a>
                            </Button>
                          ) : null}
                          <Button size="sm" variant="outline" asChild>
                            <Link href={`/cabinet/orders/${order.id}`}>Открыть</Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </div>
          <div className="space-y-3 md:hidden">
            {filtered.map((order) => (
              <Card key={order.id} className="border-0 shadow-none">
                <CardContent className="space-y-2 pt-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">{order.serviceName}</p>
                      {order.trackName ? (
                        <p className="truncate text-xs text-muted-foreground">
                          {order.artistName
                            ? `${order.trackName} · ${order.artistName}`
                            : order.trackName}
                        </p>
                      ) : null}
                      {order.addonLines && order.addonLines.length > 0 ? (
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {order.addonLines.join(", ")}
                        </p>
                      ) : null}
                    </div>
                    <StatusBadge status={order.status} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {format(new Date(order.createdAt), "d MMM yyyy", { locale: ru })} ·{" "}
                    {order.amount.toLocaleString("ru-RU")} ₽
                  </p>
                  <div className="flex flex-col gap-2">
                    {order.kind === "mastering_file" && order.downloadHref ? (
                      <Button size="sm" className="w-full" variant="secondary" asChild>
                        <a href={order.downloadHref} download={order.trackName || "master.wav"}>
                          <Download className="mr-1.5 h-3.5 w-3.5" />
                          Скачать WAV
                        </a>
                      </Button>
                    ) : null}
                    <Button size="sm" className="w-full" variant="outline" asChild>
                      <Link href={`/cabinet/orders/${order.id}`}>Открыть</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
