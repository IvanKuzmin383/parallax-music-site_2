"use client"

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { toast } from "sonner"
import { useCabinetSession } from "@/lib/cabinet/hooks/use-cabinet-session"
import {
  isUploadSubscriptionPaywallReason,
  UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED,
} from "@/lib/cabinet-upload-subscription-client"
import {
  CabinetSubscriptionPaywallDialog,
  type SubscriptionPaywallStatus,
} from "@/components/cabinet/subscription/cabinet-subscription-paywall-dialog"
import {
  CabinetSubscriptionCheckoutDialog,
  type CabinetSubscriptionCheckoutParams,
  type SubscriptionPurchaseIntent,
} from "@/components/cabinet/subscription/cabinet-subscription-checkout-dialog"
import type { PlanId } from "@/lib/plan-pricing"

type CabinetSubscriptionContextValue = {
  openPaywall: (reason?: string | null) => void
  /** Toast + paywall для блока загрузки; профиль - toast без paywall. */
  handleUploadBlock: (reason: string | null | undefined) => void
  openCheckout: (params: CabinetSubscriptionCheckoutParams, trigger?: HTMLElement | null) => void
}

const CabinetSubscriptionContext = createContext<CabinetSubscriptionContextValue | null>(null)

export function CabinetSubscriptionProvider({ children }: { children: ReactNode }) {
  const { user } = useCabinetSession()
  const [paywallOpen, setPaywallOpen] = useState(false)
  const [reason, setReason] = useState<string | null>(null)

  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const checkoutTrigger = useRef<HTMLElement | null>(null)
  const [checkoutPlanId, setCheckoutPlanId] = useState<PlanId | null>(null)
  const [checkoutSlotId, setCheckoutSlotId] = useState<string>()
  const [checkoutIntent, setCheckoutIntent] = useState<SubscriptionPurchaseIntent | undefined>()
  const [checkoutPeriod, setCheckoutPeriod] = useState<"month" | "year">("year")

  const status: SubscriptionPaywallStatus | null = user
    ? {
        subscriptionName: user.subscriptionName,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
      }
    : null

  const openPaywall = useCallback((nextReason?: string | null) => {
    checkoutTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setReason(nextReason?.trim() || UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED)
    setPaywallOpen(true)
  }, [])

  const openCheckout = useCallback((params: CabinetSubscriptionCheckoutParams, trigger?: HTMLElement | null) => {
    checkoutTrigger.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    setPaywallOpen(false)
    setCheckoutPlanId(params.planId)
    setCheckoutSlotId(params.slotId)
    setCheckoutIntent(params.purchaseIntent)
    setCheckoutPeriod(params.period === "month" ? "month" : "year")
    setCheckoutOpen(true)
  }, [])

  const handleUploadBlock = useCallback(
    (raw: string | null | undefined) => {
      const block = (raw?.trim() || UPLOAD_ACTIVE_SUBSCRIPTION_REQUIRED).trim()
      if (!isUploadSubscriptionPaywallReason(block)) {
        toast.message("Заполните профиль", {
          description: block,
          action: {
            label: "Профиль",
            onClick: () => {
              window.location.href = "/cabinet/settings?tab=profile"
            },
          },
        })
        return
      }
      openPaywall(block)
      toast.error(block, {
        action: {
          label: "Оплатить",
          onClick: () => openPaywall(block),
        },
      })
    },
    [openPaywall]
  )

  const value = useMemo(
    () => ({ openPaywall, handleUploadBlock, openCheckout }),
    [openPaywall, handleUploadBlock, openCheckout]
  )

  return (
    <CabinetSubscriptionContext.Provider value={value}>
      {children}
      <CabinetSubscriptionPaywallDialog
        open={paywallOpen}
        reason={reason}
        status={status}
        onOpenChange={setPaywallOpen}
        onCheckout={(params) => openCheckout(params, checkoutTrigger.current)}
      />
      <CabinetSubscriptionCheckoutDialog
        open={checkoutOpen}
        planId={checkoutPlanId}
        purchaseIntent={checkoutIntent}
        initialPeriod={checkoutPeriod}
        user={user}
        initialSlotId={checkoutSlotId}
        onOpenChange={setCheckoutOpen}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const trigger = checkoutTrigger.current
          checkoutTrigger.current = null
          // При переходе между окнами кнопка предыдущего окна могла исчезнуть.
          if (trigger?.isConnected && trigger !== document.body && !trigger.closest('[role="dialog"]')) {
            trigger.focus()
            if (document.activeElement === trigger) return
          }
          document.getElementById(`cabinet-checkout-${checkoutPlanId}`)?.focus()
        }}
      />
    </CabinetSubscriptionContext.Provider>
  )
}

export function useCabinetSubscription(): CabinetSubscriptionContextValue {
  const ctx = useContext(CabinetSubscriptionContext)
  if (!ctx) {
    throw new Error("useCabinetSubscription must be used within CabinetSubscriptionProvider")
  }
  return ctx
}
