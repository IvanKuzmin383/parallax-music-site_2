"use client"

import { useEffect, useRef } from "react"
import { AlertCircle, ExternalLink } from "lucide-react"
import { openCabinetSupportChat } from "@/components/cabinet/support/cabinet-support-chat"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { planIdToSubscriptionName } from "@/lib/plan-pricing"

export type ReleaseTrackLimitNoticeProps = {
  message: string
  upgradePlan: "medium" | "pro"
  multipleArtistSlots: boolean
  servicesPaid: boolean
}

export function ReleaseTrackLimitNotice({
  message, upgradePlan, multipleArtistSlots, servicesPaid,
}: ReleaseTrackLimitNoticeProps) {
  const notice = useRef<HTMLDivElement>(null)
  const plan = planIdToSubscriptionName(upgradePlan)

  useEffect(() => {
    notice.current?.focus({ preventScroll: true })
    notice.current?.scrollIntoView({ block: "nearest" })
  }, [])

  return (
    <Alert
      ref={notice}
      tabIndex={-1}
      className="scroll-my-6 border-primary/35 bg-primary/[0.06] focus-visible:ring-2 focus-visible:ring-ring"
    >
      <AlertCircle className="text-primary" />
      <AlertTitle className="min-w-0 line-clamp-none [overflow-wrap:anywhere]">{message}</AlertTitle>
      <AlertDescription className="min-w-0 gap-3 text-foreground/90">
        <p>
          Данные релиза сохранены. {servicesPaid && "Оплата услуг подтверждена. "}
          {multipleArtistSlots
            ? `У вас несколько слотов. Уточните в поддержке, как перевести нужного артиста на тариф ${plan}.`
            : "После смены тарифа вернитесь в эту вкладку и повторите отправку."}
        </p>
        {multipleArtistSlots ? (
          <Button type="button" size="sm" onClick={openCabinetSupportChat}>Написать в поддержку</Button>
        ) : (
          <Button asChild size="sm">
            <a href={`/cabinet/subscription?buy=${upgradePlan}`} target="_blank" rel="noopener noreferrer">
              Перейти на {plan}
              <ExternalLink aria-hidden="true" />
              <span className="sr-only"> в новой вкладке</span>
            </a>
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}
