import type { Metadata } from "next"
import Link from "next/link"
import { ErrorBoundary } from "@/components/error-boundary"
import { PromotionHubLanding } from "@/components/promotion-hub-landing"
import { buildPromotionMetadata } from "@/lib/promotion-metadata"
import { PROMOTION_SEO } from "@/lib/promotion-pages"
import { getServicePriceRubMap, formatRub } from "@/lib/service-prices"

export const dynamic = "force-dynamic"

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"

export const metadata: Metadata = {
  ...buildPromotionMetadata("/promotion", "hub"),
  title: { absolute: PROMOTION_SEO.hub.title },
}

export default async function PromotionHubPage() {
  const prices = await getServicePriceRubMap()
  const serviceLd = {
    "@context": "https://schema.org",
    "@type": "Service",
    name: "Продвижение музыки для артистов",
    provider: {
      "@type": "Organization",
      name: "Parallax Music",
      url: siteUrl,
    },
    areaServed: "RU",
    description: PROMOTION_SEO.hub.description,
    url: `${siteUrl}/promotion`,
    serviceType: "Music promotion",
  }

  return (
    <ErrorBoundary>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(serviceLd) }}
      />
      <main id="main-content" className="min-h-screen">
        <PromotionHubLanding />
        <section data-guide data-page-width id="budget" className="pt-14">
          <h2 className="text-3xl font-bold tracking-tight">Сколько стоит продвижение трека</h2>
          <p className="mt-4 max-w-3xl leading-relaxed text-muted-foreground">
            Выберите, где слушатель впервые услышит песню. У каждого канала своя единица оплаты.
            Количество прослушиваний зависит от реакции аудитории.
          </p>
          <dl className="mt-8 divide-y divide-white/15">
            {[
              ["/promotion/vk-ads", "VK Музыка", `от ${formatRub(prices.vk_ads)} за работу`, "Для теста двух фрагментов песни на одной аудитории. Отдельно заложите бюджет на показы."],
              ["/promotion/yandex-direct", "Яндекс Директ", `от ${formatRub(prices.yandex_ads)} за работу`, "Для переходов на страницу релиза или концерта. Рекламный бюджет рассчитывается отдельно."],
              ["/promotion/yandex-playlists", "Плейлисты Яндекс Музыки", `${formatRub(prices.playlisthub)} за плейлист`, "Для трека, который уже вышел. Итоговую цену с учётом количества подборок проверьте в PlaylistHub."],
              ["/promotion/tiktok-shorts", "Ролики у блогеров", `от ${formatRub(prices.tiktok)}`, "Для продвижения конкретного фрагмента. Заранее согласуйте число роликов и даты публикаций."],
              ["/promotion/radio", "Радио", `от ${formatRub(prices.radio)}`, "Для подачи трека на рассмотрение радиостанций. Решение о выходе в эфир принимает редакция."],
            ].map(([href, label, price, details]) => (
              <div key={href} className="grid items-baseline gap-2 py-4 md:grid-cols-[1fr_1fr_2fr] md:gap-6">
                <dt><a className="font-semibold underline underline-offset-4 hover:text-primary" href={href}>{label}</a></dt>
                <dd className="font-medium tabular-nums">{price}</dd>
                <dd className="text-sm leading-relaxed text-muted-foreground">{details}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section data-guide data-page-width id="calendar" className="py-16">
          <div>
            <h2 className="text-3xl font-bold tracking-tight">План продвижения релиза на 30 дней</h2>
            <p className="mt-4 max-w-3xl leading-relaxed text-muted-foreground">
              Возьмём премьеру на 15-й день. Если хотите проверить спрос на песню, выберите один канал и цель,
              например переходы к треку. Для эфира заранее подайте запись на радио, для коротких роликов
              согласуйте публикации с блогерами. Если срок уже близко, уточните доступные даты до оплаты.
            </p>
            <ol className="mt-9 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              {[
                ["1-7", "Подготовьте релиз", "Проверьте статус доставки. Снимите исходные показатели за неделю. Отделите расходы на работу команды от денег на показы.", "/distribution#release-timing", "Сроки выхода"],
                ["8-14", "Проверьте анонс", "Соберите страницу премьеры. Сделайте две версии ролика с разными фрагментами. Для каждой используйте отдельную метку ссылки.", "/features/snippets", "Сделать сниппет"],
                ["15-21", "Запустите рекламу", "Проверьте ссылки после выхода. При бюджете на показы 10 000 ₽ можно выделить по 2 000 ₽ на каждый из двух тестов и оставить 6 000 ₽ на лучший вариант.", "/promotion/vk-ads", "Реклама в VK"],
                ["22-30", "Сравните результаты", "Рассчитайте стоимость перехода и сверьте динамику сохранений. Если клики есть, а слушателей мало, проверьте страницу релиза, прежде чем тратить остаток.", "/distribution#analytics", "Как читать отчёты"],
              ].map(([days, title, copy, href, label]) => (
                <li key={days} className="flex flex-col gap-3 border-t border-white/15 pt-5">
                  <span className="text-sm font-semibold text-primary">Дни {days}</span>
                  <h3 className="text-lg font-semibold">{title}</h3>
                  <p className="grow text-sm leading-relaxed text-muted-foreground">{copy}</p>
                  <a className="font-medium underline underline-offset-4" href={href}>{label}</a>
                </li>
              ))}
            </ol>
            <nav aria-label="Подготовка кампании" className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm underline underline-offset-4">
              <Link href="/promotion/first-listeners" prefetch={false}>Как привлечь первых слушателей</Link>
              <a href="/offer/promotion">Условия продвижения релизов</a>
              <a href="/offer/playlist">Условия размещения в плейлистах</a>
            </nav>
          </div>
        </section>
      </main>
    </ErrorBoundary>
  )
}
