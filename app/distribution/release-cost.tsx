"use client"

import { useState } from "react"
import Link from "next/link"
import { Input } from "@/components/ui/input"
import { calculateFixPackTotalRub } from "@/lib/fix-pack-pricing"
import { PLAN_PRICES } from "@/lib/plan-pricing"
import {
  getEarliestAvailableReleaseDate,
  getReleaseDateTier,
  RELEASE_DATE_STANDARD_FROM_CALENDAR_DAYS,
  RELEASE_DATE_TIER_LABEL,
  RELEASE_DATE_TIER_PRICE_RUB,
} from "@/lib/release-date-tiers"
import { parseLocalDateFromYyyyMmDd, toReleaseDateYyyyMmDd } from "@/lib/release-date-validation"
import { getTrackLimit } from "@/lib/subscription-plans"

const fix = calculateFixPackTotalRub(1)
const start = PLAN_PRICES.start.priceMonth

function rub(value: number) {
  return value.toLocaleString("ru-RU") + " ₽"
}

export function ReleaseCost() {
  const [date, setDate] = useState("")
  const selected = parseLocalDateFromYyyyMmDd(date)
  const tier = date ? selected && getReleaseDateTier(selected) : "standard"
  const fee = tier && RELEASE_DATE_TIER_PRICE_RUB[tier]

  return (
    <section aria-labelledby="single-price" className="min-w-0 rounded-2xl border border-border/60 bg-card/80 p-5 sm:p-8">
      <h2 id="single-price" className="text-2xl font-semibold tracking-tight">Сколько стоит выпустить сингл?</h2>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <label className="text-sm font-medium" htmlFor="release-date">Дата выхода</label>
        <button
          type="button"
          className="text-sm underline underline-offset-4 hover:text-primary"
          onClick={() => setDate(toReleaseDateYyyyMmDd(getEarliestAvailableReleaseDate()) ?? "")}
        >
          Ближайшая дата
        </button>
      </div>
      <Input
        id="release-date"
        type="date"
        className="mt-2 h-11 min-w-0 w-full dark:[color-scheme:dark]"
        value={date}
        onChange={(event) => setDate(event.target.value)}
        aria-invalid={!tier}
        aria-describedby="release-quote"
      />
      <div id="release-quote" aria-live="polite" aria-atomic="true" className="mt-4 space-y-4">
        {tier && fee !== null ? (
          <>
            <p className="text-sm text-muted-foreground">
              {date ? RELEASE_DATE_TIER_LABEL[tier] : `При загрузке за ${RELEASE_DATE_STANDARD_FROM_CALENDAR_DAYS} календарных дней или раньше`}
              {fee ? ` · доплата ${rub(fee)} за релиз` : " · без доплаты за срок"}
            </p>
            <dl className="divide-y divide-border/60 border-y border-border/60">
              {[
                { name: "Fix", terms: "Один трек, разовая оплата", price: fix },
                { name: "Start", terms: `Месяц подписки, до ${getTrackLimit("Start")} треков в каталоге`, price: start },
              ].map(({ name, terms, price }) => (
                <div key={name} className="flex items-center justify-between gap-3 py-4">
                  <dt>
                    <span className="font-semibold">{name}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">{terms}</span>
                  </dt>
                  <dd className="shrink-0 text-right tabular-nums">
                    <strong className="block text-2xl tracking-tight">{rub(price + fee)}</strong>
                    {fee > 0 && <span className="text-xs text-muted-foreground">{rub(price)} + {rub(fee)}</span>}
                  </dd>
                </div>
              ))}
            </dl>
            {fee > 0 && <p className="text-sm text-muted-foreground">Площадки могут опубликовать трек позже выбранной даты.</p>}
          </>
        ) : (
          <p className="text-sm text-destructive">
            Выберите будний день начиная с {getEarliestAvailableReleaseDate().toLocaleDateString("ru-RU")}.
          </p>
        )}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        Расчёт для первого сингла при загрузке сегодня, без дополнительных услуг.
        На Start учтён первый месяц. При продлении подписки следующий месяц оплачивается отдельно.
      </p>
      <Link href="/pricing" className="mt-4 inline-block text-sm font-medium underline underline-offset-4">
        Все тарифы и условия оплаты
      </Link>
    </section>
  )
}
