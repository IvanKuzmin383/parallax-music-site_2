"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { OrderView } from "../types"
import type { OrderFilterKey } from "../order-status-map"
import { matchesOrderFilter } from "../order-status-map"
import { mapServiceFulfillmentToOrderView } from "../adapters/map-service-fulfillment"
import { masteringFileOrderId } from "@/lib/tools-mastering-pricing"

type MasteringFileApiItem = {
  id: string
  fileName: string
  used?: "free" | "credit"
  createdAt: string
  expiresAt: string
  downloadPath: string
}

function mapMasteringFileToOrderView(item: MasteringFileApiItem): OrderView {
  return {
    id: masteringFileOrderId(item.id),
    serviceName: "Онлайн-мастеринг",
    category: "ai",
    createdAt: item.createdAt,
    amount: 0,
    status: "completed",
    trackName: item.fileName,
    description:
      item.used === "free"
        ? "Бесплатное скачивание · повторно из заказов"
        : "Скачивание по кредиту · повторно из заказов",
    kind: "mastering_file",
    downloadHref: item.downloadPath,
    expiresAt: item.expiresAt,
    isMock: false,
  }
}

async function fetchOrders(filter: OrderFilterKey, signal: AbortSignal) {
  const apiFilter =
    filter === "in_progress" ? "in_work" : filter === "completed" ? "done" : "all"
  const [fulfillmentsRes, masteringRes] = await Promise.all([
    fetch(`/api/cabinet/service-fulfillments?filter=${encodeURIComponent(apiFilter)}`, {
      credentials: "include",
      signal,
    }),
    fetch("/api/cabinet/tools/mastering/files", { credentials: "include", signal }),
  ])
  let apiOrders: OrderView[] = []
  if (fulfillmentsRes.ok) {
    const data = (await fulfillmentsRes.json()) as {
      items?: Parameters<typeof mapServiceFulfillmentToOrderView>[0][]
    }
    apiOrders = (data.items ?? []).map(mapServiceFulfillmentToOrderView)
  }
  if (masteringRes.ok) {
    const data = (await masteringRes.json()) as { items?: MasteringFileApiItem[] }
    apiOrders = [...apiOrders, ...(data.items ?? []).map(mapMasteringFileToOrderView)]
  }
  apiOrders.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )
  return apiOrders.filter((o) => matchesOrderFilter(o.status, filter))
}

export function useCabinetOrders(filter: OrderFilterKey = "all") {
  const [result, setResult] = useState<{ filter: OrderFilterKey; orders: OrderView[] } | null>(null)
  const pending = useRef<AbortController | null>(null)

  const load = useCallback(() => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const { signal } = controller
    return fetchOrders(filter, signal).then(
      orders => { if (!signal.aborted) setResult({ filter, orders }) },
      () => { if (!signal.aborted) setResult({ filter, orders: [] }) },
    )
  }, [filter])

  useEffect(() => {
    void load()
    return () => pending.current?.abort()
  }, [load])

  const reload = useCallback(() => {
    setResult(null)
    return load()
  }, [load])
  const current = result?.filter === filter ? result : null
  return { orders: current?.orders ?? [], loading: !current, reload }
}

export function useCabinetOrderById(orderId: string) {
  const { orders, loading } = useCabinetOrders("all")
  const order = orders.find((o) => o.id === orderId)
  return { order, loading }
}
