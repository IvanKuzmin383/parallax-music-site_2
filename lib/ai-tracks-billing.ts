import { AI_TRACKS_PRICE_RUB } from "@/lib/ai-tracks-config"
import type { PoolClient } from "pg"
import {
  applyWalletMovement,
  debitWalletForServicePayment,
  refundWalletForServicePayment,
} from "@/lib/cabinet-balance"

export function aiTracksWalletOrderId(jobId: string): string {
  return `ai-tracks:${jobId}`
}

type AiTracksPayment = {
  userId: string
  jobId: string
  priceRub?: number
}

function paymentDetails(params: AiTracksPayment, type: "service_payment" | "refund") {
  return {
    userId: params.userId,
    amount: params.priceRub ?? AI_TRACKS_PRICE_RUB,
    orderId: aiTracksWalletOrderId(params.jobId),
    note: type === "refund"
      ? `Возврат AI-генерации (${params.jobId})`
      : `AI-генерация музыки (${params.jobId})`,
  }
}

export function chargeAiTracksGeneration(params: AiTracksPayment) {
  return debitWalletForServicePayment(paymentDetails(params, "service_payment"))
}

export function refundAiTracksGeneration(params: AiTracksPayment) {
  return refundWalletForServicePayment(paymentDetails(params, "refund"))
}

export function applyAiTracksPayment(
  client: PoolClient,
  type: "service_payment" | "refund",
  params: AiTracksPayment
) {
  const { orderId, ...details } = paymentDetails(params, type)
  return applyWalletMovement(client, { type, key: orderId, ...details })
}
