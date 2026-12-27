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

const fieldClass = "mt-2 h-11 border-white/20 bg-white/[0.06] dark:bg-white/[0.06] focus-visible:border-[var(--home-accent)] focus-visible:ring-primary/25"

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
      monthly: false,
      terms: `${tracks} × ${rub(getFixPackUnitPriceRub(tracks))}`,
      price: calculateFixPackTotalRub(tracks),
    },
    {
      name,
      monthly: true,
      terms: limit === null ? "Без лимита треков" : `До ${limit} треков в каталоге`,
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
    <section id="release-cost" aria-labelledby="release-price" className="min-w-0 scroll-mt-24 rounded-2xl border border-white/10 bg-card/95 p-5 sm:p-8">
      <h2 id="release-price" className="text-balance text-xl font-semibold tracking-tight sm:text-2xl">Рассчитайте стоимость релиза</h2>
      <label className="mt-5 block text-sm font-medium" htmlFor="release-tracks">Количество треков в релизе</label>
      <Input
        id="release-tracks"
        type="number"
        min={FIX_PACK_TRACKS_MIN}
        max={MAX_FIX_PACK_ORDER}
        step={1}
        className={fieldClass}
        value={count}
        onChange={(event) => setCount(event.target.value)}
        aria-invalid={!validCount}
        aria-describedby="release-quote"
      />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <label className="text-sm font-medium" htmlFor="release-date">Дата выхода</label>
        <button
          type="button"
          className="text-sm font-medium underline decoration-white/30 underline-offset-4 transition-colors hover:text-[var(--home-accent)]"
          onClick={() => setDate(toReleaseDateYyyyMmDd(getEarliestAvailableReleaseDate()) ?? "")}
        >
          Ближайшая дата
        </button>
      </div>
      <Input
        id="release-date"
        type="date"
        className={`${fieldClass} [color-scheme:dark]`}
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
              {fee ? ` · разовая доплата ${rub(fee)} за весь релиз включена в расчёт` : " · без доплаты за срок"}
            </p>
            <dl className="divide-y divide-border/60 border-y border-border/60">
              {getReleaseOptions(tracks).map(({ name, terms, monthly, price }) => (
                <div key={name} className="flex items-center justify-between gap-3 py-4">
                  <dt>
                    <span className="font-semibold">{name}{monthly && fee > 0 && " · первый месяц"}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">{terms}</span>
                  </dt>
                  <dd className="shrink-0 text-right tabular-nums">
                    <strong className="block text-xl tracking-tight sm:text-2xl">{rub(price + fee)}</strong>
                    <span className="block text-xs text-muted-foreground">
                      {!monthly ? "разово" : fee > 0 ? `далее ${rub(price)}/мес.` : "в месяц"}
                    </span>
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
