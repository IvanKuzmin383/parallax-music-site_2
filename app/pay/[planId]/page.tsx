import { notFound, redirect } from "next/navigation"
import { cabinetAuthHref } from "@/lib/cabinet-next-path"
import { payUrlForPlan } from "@/lib/cabinet-subscription-catalog"
import { legacyPaymentReturnHref } from "@/lib/payment-return"
import { isPlanId } from "@/lib/plan-pricing"

type Props = {
  params: Promise<{ planId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function LegacyPlanPage({ params, searchParams }: Props): Promise<never> {
  const { planId } = await params
  if (!isPlanId(planId)) notFound()

  const query = await searchParams
  const paymentReturn = legacyPaymentReturnHref(query)
  if (paymentReturn) redirect(paymentReturn)

  const period = query.period === "month" ? "month" : "year"
  redirect(cabinetAuthHref(payUrlForPlan(planId, { period })))
}

