import { HERO_BACKGROUND } from "@/lib/hero-background"
import type { Metadata } from "next"
import Link from "next/link"
import { ErrorBoundary } from "@/components/error-boundary"
import { Pricing } from "@/components/pricing"
import { FaqSection } from "@/components/faq-section"
import { Contact } from "@/components/contact"
import { calculateFixPackTotalRub } from "@/lib/fix-pack-pricing"
import { PLAN_PRICES } from "@/lib/plan-pricing"
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Тарифы дистрибуции музыки",
  description:
    "Подписка или тариф Fix за трек. Создайте кабинет, выберите тариф и выпустите релиз на 50+ площадок без комиссии с роялти.",
  alternates: { canonical: "/pricing" },
  openGraph: {
    images: [HERO_BACKGROUND.jpg],
    title: "Тарифы дистрибуции музыки | Parallax Music",
    description: "Прозрачные тарифы: подписка или разовая оплата Fix.",
    url: `${siteUrl}/pricing`,
  },
}

export default function PricingPage() {
  return (
    <ErrorBoundary>
      <main id="main-content" className="min-h-screen">
        <Pricing asPageHeader />
        <section className="border-t border-border/40 py-14">
          <div className="container mx-auto max-w-5xl px-4">
            <h2 className="mb-6 text-3xl font-semibold tracking-tight">Как выбрать между подпиской и Fix</h2>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-lg font-semibold">Один трек с разовой оплатой</h3>
                <p className="text-muted-foreground">
                  Если хотите выпустить один трек без подписки, Fix стоит {calculateFixPackTotalRub(1)} ₽.
                  Стоимость зависит от количества треков в заказе.
                </p>
                <Link href="/pricing?billing=onetime#pricing" className="inline-block text-sm font-medium underline underline-offset-4">
                  Посмотреть цены Fix
                </Link>
              </div>
              <div className="space-y-2">
                <h3 className="text-lg font-semibold">Три трека в течение месяца</h3>
                <p className="text-muted-foreground">
                  Если планируете загрузить три трека за месяц, Start стоит {PLAN_PRICES.start.priceMonth} ₽ за месяц
                  и позволяет загрузить до трёх треков. Эти же три трека в одном заказе Fix стоят {calculateFixPackTotalRub(3).toLocaleString("ru-RU")} ₽.
                  Для следующих загрузок по подписке нужен активный тариф.
                </p>
                <Link href="/pricing?billing=subscription#pricing" className="inline-block text-sm font-medium underline underline-offset-4">
                  Сравнить подписки
                </Link>
              </div>
            </div>
          </div>
        </section>
        <section className="mx-auto max-w-4xl px-6 pb-12">
          <h2 className="mb-4 text-2xl font-bold">Два сингла с перерывом в несколько месяцев</h2>
          <p className="leading-relaxed text-muted-foreground">
            Если оплачивать каждый сингл отдельно по Fix, два заказа обойдутся в {2 * calculateFixPackTotalRub(1)} ₽.
            Два отдельных месяца Start стоят {2 * PLAN_PRICES.start.priceMonth} ₽. Если оставите подписку активной
            между загрузками, прибавляйте по {PLAN_PRICES.start.priceMonth} ₽ за каждый дополнительный месяц.
            Проверьте автопродление в настройках профиля. Эти суммы не включают доплату за срочность.
          </p>
          <Link className="mt-4 inline-block underline underline-offset-4" href="/distribution#release-cost">Рассчитать выпуск с учётом даты</Link>
        </section>
        <FaqSection />
        <Contact />
      </main>
    </ErrorBoundary>
  )
}
