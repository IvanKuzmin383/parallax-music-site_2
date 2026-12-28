"use client"

import { useEffect } from "react"
import { saveStageIdentifiers } from "@/lib/stage-conversions"

/** Очередь ym создаётся до гидратации в RootLayout, загрузчик может запуститься позднее. */
export function StageMetrikaVisit({ counterId }: { counterId: string }) {
  useEffect(() => {
    const ym = (window as Window & {
      ym?: (id: number, action: "getClientID", callback: (id: string) => void) => void
    }).ym
    saveStageIdentifiers(counterId, new URLSearchParams(location.search).get("yclid"), ym)
  }, [counterId])
  return null
}
