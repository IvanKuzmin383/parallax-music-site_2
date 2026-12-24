import type { Metadata } from "next"
import Link from "next/link"
import { Check } from "lucide-react"
import { ErrorBoundary } from "@/components/error-boundary"
import { MarketingHero } from "@/components/marketing/marketing-hero"
import { marketingGlassPanelClass } from "@/components/marketing/marketing-glass"
import { Button } from "@/components/ui/button"
import { DISTRIBUTION_POINTS } from "@/lib/marketing/distribution-points"
import { MIN_RELEASE_WORKING_DAYS_AHEAD } from "@/lib/release-date-validation"
import { RELEASE_DATE_STANDARD_FROM_CALENDAR_DAYS, RELEASE_DATE_TIER_PRICE_RUB } from "@/lib/release-date-tiers"
import { cn } from "@/lib/utils"

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"

export const metadata: Metadata = {
  title: "Дистрибуция музыки на 50+ площадок",
  description:
    "Выпустите трек на Яндекс Музыку, VK, Spotify, Apple Music и другие площадки. Роялти без комиссии дистрибьютора, ИИ-релизы принимаем, релизы остаются в дистрибуции после окончания подписки.",
  alternates: { canonical: "/distribution" },
  openGraph: {
    title: "Дистрибуция музыки на 50+ площадок | Parallax Music",
    description:
      "Один кабинет: загрузка, модерация, релиз и роялти. Без комиссии с доходов артиста.",
    url: `${siteUrl}/distribution`,
  },
}

export default function DistributionPage() {
  return (
    <ErrorBoundary>
      <main id="main-content" className="min-h-screen">
        <MarketingHero
          title="Выпустите музыку"
          titleHighlight="на 50+ площадок"
          description="Выпускайте синглы, EP и альбомы. Загрузите материалы в кабинет, пройдите модерацию и следите за статусом отправки."
          primaryHref="/pricing"
          primaryLabel="Выбрать тариф"
          secondaryHref="/cabinet?tab=register"
          secondaryLabel="Создать кабинет"
        />

        <section id="platforms" className="scroll-mt-24 border-t border-border/40 py-16 md:py-20">
          <div className="container mx-auto grid gap-10 px-4 md:grid-cols-2">
            <div className="space-y-4">
              <h2 className="text-3xl font-semibold tracking-tight">На каких площадках выйдет релиз</h2>
              <p className="text-muted-foreground">
                Среди площадок дистрибуции Яндекс Музыка, VK Музыка, Spotify, Apple Music, YouTube и TikTok.
                Список площадок для вашего релиза доступен при оформлении заявки в кабинете.
              </p>
            </div>
            <div className="space-y-4">
              <h2 className="text-3xl font-semibold tracking-tight">Что подготовить к выпуску</h2>
              <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
                <li>Стереотреки в несжатом WAV PCM, 44,1 кГц, 16 или 24 бит.</li>
                <li>Обложку JPEG или PNG, 3000 × 3000 пикселей.</li>
                <li>Названия релиза и треков, имена исполнителей и авторов, желаемую дату выпуска.</li>
              </ul>
            </div>
          </div>
        </section>

        <section id="release-timing" className="scroll-mt-24 border-t border-border/40 py-14 md:py-16">
          <div className="container mx-auto max-w-3xl space-y-4 px-4">
            <h2 className="text-3xl font-semibold tracking-tight">Как быстро можно выпустить трек на площадках?</h2>
            <p className="text-muted-foreground">
              В кабинете можно выбрать ускоренную загрузку за {RELEASE_DATE_TIER_PRICE_RUB.accelerated.toLocaleString("ru-RU")} ₽
              и запланировать выход уже через {MIN_RELEASE_WORKING_DAYS_AHEAD} рабочих дня.
              При коротком сроке площадки могут обработать релиз позже выбранной даты.
            </p>
            <p className="text-muted-foreground">
              Для стандартного выпуска и питчинга планируйте не менее {RELEASE_DATE_STANDARD_FROM_CALENDAR_DAYS} календарных дней.
            </p>
          </div>
        </section>

        <section className="border-t border-border/40 py-16 md:py-20">
          <div className="container mx-auto px-4">
            <h2 className="mb-10 text-3xl font-bold tracking-tight md:text-4xl">
              Почему артисты выбирают нас
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {DISTRIBUTION_POINTS.map((point) => (
                <article key={point.title} className={cn(marketingGlassPanelClass, "p-5")}>
                  <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Check className="h-4 w-4" aria-hidden />
                  </div>
                  <h3 className="mb-2 text-lg font-semibold">{point.title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{point.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="analytics" className="scroll-mt-24 border-t border-border/40 py-16 md:py-20">
          <div className="container mx-auto max-w-3xl px-4 text-center">
            <div className="mb-12 text-left">
              <h2 className="mb-3 text-3xl font-semibold tracking-tight">Аналитика и роялти</h2>
              <p className="text-muted-foreground">
                Смотрите прослушивания по площадкам и периодам. В разделе финансов доступны отчёты,
                начисления роялти и история операций. Условия выпуска и выплаты зависят от выбранного тарифа.
              </p>
            </div>
            <h2 className="mb-4 text-3xl font-bold md:text-4xl">Как выпустить релиз</h2>
            <ol className="mb-4 space-y-3 text-left">
              {[
                { title: "Подготовьте материалы", description: "Соберите треки, обложку, названия и данные об исполнителях и авторах." },
                { title: "Выберите способ оплаты", description: "Откройте кабинет и выберите подписку или разовую оплату Fix." },
                { title: "Назначьте дату выхода", description: "Загрузите материалы, выберите площадки и отправьте релиз на модерацию." },
                { title: "Следите за статусом", description: "После проверки мы отправим релиз на площадки. Если нужны правки, проверьте замечания в кабинете." },
              ].map(({ title, description }, index) => (
                <li key={title} className={cn(marketingGlassPanelClass, "p-4")}>
                  <h3 className="mb-1 font-semibold">{index + 1}. {title}</h3>
                  <p className="text-muted-foreground">{description}</p>
                </li>
              ))}
            </ol>
            <Link
              href="/blog/kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah"
              className="mb-8 inline-block text-sm font-medium underline underline-offset-4"
            >
              Подробный гайд первого релиза
            </Link>
            <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button
                size="lg"
                className="bg-primary px-8 uppercase tracking-wider text-primary-foreground hover:bg-primary/90"
                asChild
              >
                <Link href="/pricing">Выбрать тариф</Link>
              </Button>
              <Button size="lg" variant="outline" className="uppercase tracking-wider" asChild>
                <Link href="/features" prefetch={false}>
                  Все возможности
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>
    </ErrorBoundary>
  )
}
