"use client"

import { useState } from "react"
import Link from "next/link"
import { Input } from "@/components/ui/input"
import {
  calculateFixPackTotalRub,
  cheaperFixPack,
  FIX_PACK_TRACKS_MIN,
  getFixPackUnitPriceRub,
  isValidFixPackTracksCount,
  MAX_FIX_PACK_ORDER,
} from "@/lib/fix-pack-pricing"
import { PLAN_IDS, PLAN_PRICES, planIdToSubscriptionName } from "@/lib/plan-pricing"
import {
  getEarliestAvailableReleaseDate,
  getReleaseDateTier,
  RELEASE_DATE_STANDARD_FROM_CALENDAR_DAYS,
  RELEASE_DATE_TIER_LABEL,
  RELEASE_DATE_TIER_PRICE_RUB,
} from "@/lib/release-date-tiers"
import { parseLocalDateFromYyyyMmDd, toReleaseDateYyyyMmDd } from "@/lib/release-date-validation"
import { getTrackLimit } from "@/lib/subscription-plans"

function getReleaseOptions(tracks: number) {
  const plan = PLAN_IDS.find((id) => {
    const limit = getTrackLimit(planIdToSubscriptionName(id))
    return limit === null || tracks <= limit
  }) ?? "pro"
  const name = planIdToSubscriptionName(plan)
  const limit = getTrackLimit(name)
  return [
    {
      name: "Fix",
      terms: `Разовая оплата · ${tracks} × ${rub(getFixPackUnitPriceRub(tracks))}`,
      price: calculateFixPackTotalRub(tracks),
    },
    {
      name,
      terms: limit === null ? "Первый месяц, без лимита треков" : `Первый месяц, до ${limit} треков в каталоге`,
      price: PLAN_PRICES[plan].priceMonth,
    },
  ]
}

function rub(value: number) {
  return value.toLocaleString("ru-RU") + " ₽"
}

export function ReleaseCost() {
  const [count, setCount] = useState("1")
  const tracks = /^\d+$/.test(count) ? Number(count) : NaN
  const betterPack = cheaperFixPack(tracks)
  const validCount = isValidFixPackTracksCount(tracks)
  const [date, setDate] = useState("")
  const selected = parseLocalDateFromYyyyMmDd(date)
  const tier = date ? selected && getReleaseDateTier(selected) : "standard"
  const fee = tier && RELEASE_DATE_TIER_PRICE_RUB[tier]

  return (
    <section id="release-cost" aria-labelledby="release-price" className="min-w-0 scroll-mt-24 rounded-2xl border border-border/60 bg-card/80 p-5 sm:p-8">
      <h2 id="release-price" className="text-2xl font-semibold tracking-tight">Сколько стоит выпустить сингл, EP или альбом?</h2>
      <label className="mt-5 block text-sm font-medium" htmlFor="release-tracks">Количество треков в релизе</label>
      <Input
        id="release-tracks"
        type="number"
        min={FIX_PACK_TRACKS_MIN}
        max={MAX_FIX_PACK_ORDER}
        step={1}
        className="mt-2 h-11"
        value={count}
        onChange={(event) => setCount(event.target.value)}
        aria-invalid={!validCount}
        aria-describedby="release-quote"
      />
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
        {!validCount && (
          <p className="text-sm text-destructive">Введите целое число треков от {FIX_PACK_TRACKS_MIN} до {MAX_FIX_PACK_ORDER}.</p>
        )}
        {!tier && (
          <p className="text-sm text-destructive">
            Выберите будний день начиная с {getEarliestAvailableReleaseDate().toLocaleDateString("ru-RU")}.
          </p>
        )}
        {validCount && tier && fee !== null && (
          <>
            <p className="text-sm text-muted-foreground">
              {date ? RELEASE_DATE_TIER_LABEL[tier] : `При загрузке за ${RELEASE_DATE_STANDARD_FROM_CALENDAR_DAYS} календарных дней или раньше`}
              {fee ? ` · доплата ${rub(fee)} за весь релиз` : " · без доплаты за срок"}
            </p>
            <dl className="divide-y divide-border/60 border-y border-border/60">
              {getReleaseOptions(tracks).map(({ name, terms, price }) => (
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
            {betterPack && (
              <p className="text-sm leading-relaxed">
                Выгоднее купить пакет Fix на {betterPack.count} треков за {rub(betterPack.total)}.
                Скидка действует на весь пакет. Доплата за срок рассчитывается отдельно.
              </p>
            )}
            {fee > 0 && <p className="text-sm text-muted-foreground">Площадки могут опубликовать релиз позже выбранной даты.</p>}
          </>
        )}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        Расчёт для первого релиза одного артиста при загрузке сегодня, без дополнительных услуг.
        При продлении подписки каждый следующий месяц оплачивается отдельно.
      </p>
      <Link href="/pricing" className="mt-4 inline-block text-sm font-medium underline underline-offset-4">
        Все тарифы и условия оплаты
      </Link>
    </section>
  )
}
