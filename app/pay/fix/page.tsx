import { redirect } from "next/navigation"
import { cabinetAuthHref } from "@/lib/cabinet-next-path"
import { payUrlForFix } from "@/lib/cabinet-subscription-catalog"
import { getTrackPurchaseQuote } from "@/lib/fix-pack-pricing"
import { legacyPaymentReturnHref } from "@/lib/payment-return"

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function LegacyFixPage({ searchParams }: Props): Promise<never> {
  const query = await searchParams
  const paymentReturn = legacyPaymentReturnHref(query)
  if (paymentReturn) redirect(paymentReturn)

  const tracks = query.tracks ?? "5"
  const quote = typeof tracks === "string" ? getTrackPurchaseQuote(tracks) : null
  redirect(cabinetAuthHref(payUrlForFix(quote?.tracksCount ?? null)))
}
