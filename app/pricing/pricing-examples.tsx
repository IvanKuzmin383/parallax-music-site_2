"use client"

import Link from "next/link"
import { calculateFixPackTotalRub } from "@/lib/fix-pack-pricing"
import { useI18n } from "@/lib/i18n-context"
import { calculateTotalAmount } from "@/lib/plan-pricing"

export function PricingExamples() {
  const { t, locale } = useI18n()
  const copy = t.pricing.examples
  const amount = (rub: number) => rub.toLocaleString(locale === "en" ? "en-US" : "ru-RU")
  const single = calculateFixPackTotalRub(1)
  const month = calculateTotalAmount("start", "month", 1)

  return (
    <>
      <section className="border-t border-border/40 py-14">
        <div className="container mx-auto max-w-5xl px-4">
          <h2 className="mb-6 text-3xl font-semibold tracking-tight">{copy.title}</h2>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <h3 className="text-lg font-semibold">{copy.singleTitle}</h3>
              <p className="text-muted-foreground">{copy.single.replace("{fix}", amount(single))}</p>
              <Link href="/pricing?billing=onetime#pricing" className="inline-block text-sm font-medium underline underline-offset-4">
                {copy.fixLink}
              </Link>
            </div>
            <div className="space-y-2">
              <h3 className="text-lg font-semibold">{copy.monthlyTitle}</h3>
              <p className="text-muted-foreground">
                {copy.monthly.replace("{start}", amount(month)).replace("{fix}", amount(calculateFixPackTotalRub(3)))}
              </p>
              <Link href="/pricing?billing=subscription&period=month#pricing" className="inline-block text-sm font-medium underline underline-offset-4">
                {copy.subscriptionLink}
              </Link>
            </div>
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-4xl px-6 pb-12">
        <h2 className="mb-4 text-2xl font-bold">{copy.separateTitle}</h2>
        <p className="leading-relaxed text-muted-foreground">
          {copy.separate
            .replace("{fix}", amount(2 * single))
            .replace("{twoMonths}", amount(2 * month))
            .replace("{start}", amount(month))}
        </p>
        <Link className="mt-4 inline-block underline underline-offset-4" href="/distribution#release-cost">
          {copy.calculatorLink}
        </Link>
      </section>
    </>
  )
}
