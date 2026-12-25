import { ServiceGuide } from "@/components/marketing/service-guide"
import type { Metadata } from "next"
import { getServicePriceRub } from "@/lib/service-prices"
import { TOOLS_STORY_VIDEO_DOWNLOAD_PRICE_RUB } from "@/lib/tools-story-video-pricing"
import { notFound } from "next/navigation"
import { ErrorBoundary } from "@/components/error-boundary"
import { PublicLandingView } from "@/components/marketing/public-landing-view"
import { isFeatureLandingSlug, PUBLIC_LANDINGS } from "@/lib/marketing/public-landings"
import { EXTRA_SERVICE_PAGES, isExtraServiceSlug } from "@/lib/marketing/extra-service-pages"
import { MarketingHero } from "@/components/marketing/marketing-hero"
import { MasteringComparePlayer } from "@/components/home/mastering-compare-player"
import { TOOLS_MASTERING_DOWNLOAD_PRICE_RUB, TOOLS_MASTERING_FILE_TTL_DAYS } from "@/lib/tools-mastering-pricing"

/** Лендинги читают searchParams (возврат с оплаты в кабинете) - без dynamic контент не попал бы в SSR. */
export const dynamic = "force-dynamic"

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"

type PageProps = {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  if (isExtraServiceSlug(slug)) {
    const service = EXTRA_SERVICE_PAGES[slug]
    return {
      title: service.title,
      description: service.description,
      alternates: { canonical: `/features/${slug}` },
      openGraph: { type: "website", title: service.title, description: service.description, url: `${siteUrl}/features/${slug}` },
    }
  }
  if (!isFeatureLandingSlug(slug)) return {}
  const landing = PUBLIC_LANDINGS[slug]
  return {
    title: { absolute: landing.title },
    description: landing.description,
    alternates: { canonical: landing.path },
    openGraph: {
      type: "website",
      url: `${siteUrl}${landing.path}`,
      title: landing.title,
      description: landing.description,
    },
  }
}

export default async function FeaturePage({ params }: PageProps) {
  const { slug } = await params
  if (isExtraServiceSlug(slug)) {
    const service = EXTRA_SERVICE_PAGES[slug]
    const cost = slug === "music-video" ? (await getServicePriceRub("music_video")) + " ₽ за клип"
      : slug === "business-music" ? (await getServicePriceRub("business_music")) + " ₽ за трек"
      : slug === "snippets" ? "Первое скачивание бесплатно, далее " + TOOLS_STORY_VIDEO_DOWNLOAD_PRICE_RUB + " ₽"
      : undefined
    return (
      <main id="main-content" className="min-h-screen">
        <MarketingHero
          align="left"
          className="min-h-0 md:min-h-0"
          title={service.title}
          description={cost ? service.description + " " + cost : service.description}
          primaryHref={`/cabinet?next=${encodeURIComponent(service.cabinetPath)}`}
          primaryLabel={service.action}
          secondaryHref="/features"
          secondaryLabel="Все инструменты"
        />
        {slug === "online-mastering" && (
          <section aria-labelledby="mastering-demo-title" className="mx-auto grid max-w-5xl gap-6 px-4 pb-10 sm:px-6 md:grid-cols-2">
            <div className="space-y-3">
              <h2 id="mastering-demo-title" className="text-xl font-semibold">Послушайте до и после мастеринга</h2>
              <p className="text-sm text-muted-foreground">Переключайте версии одного фрагмента во время воспроизведения.</p>
              <MasteringComparePlayer beforeLabel="До мастеринга" afterLabel="После мастеринга" />
            </div>
            <div className="space-y-3">
              <h2 className="text-xl font-semibold">Скачивание мастера</h2>
              <p className="text-muted-foreground">
                Сравните исходный звук и обработку в кабинете перед экспортом. Первое скачивание WAV бесплатно,
                каждое следующее стоит {TOOLS_MASTERING_DOWNLOAD_PRICE_RUB} ₽. Сохранённый мастер можно повторно
                скачать из заказов в течение {TOOLS_MASTERING_FILE_TTL_DAYS} дней.
              </p>
            </div>
          </section>
        )}
        <div className={`mx-auto grid max-w-5xl gap-5 px-4 pb-20 sm:px-6${slug === "online-mastering" ? "" : " sm:grid-cols-2"}`}>
          <section className="rounded-2xl border border-border bg-card/60 p-6">
            <h2 className="mb-2 text-xl font-semibold">Что понадобится</h2>
            <p className="text-muted-foreground">{service.requirements}</p>
          </section>
          {slug !== "online-mastering" && <section className="rounded-2xl border border-border bg-card/60 p-6">
            <h2 className="mb-2 text-xl font-semibold">Условия</h2>
            <p className="text-muted-foreground">{service.terms}</p>
          </section>}
        </div>
        <ServiceGuide slug={slug} />
      </main>
    )
  }
  if (!isFeatureLandingSlug(slug)) notFound()
  const landing = PUBLIC_LANDINGS[slug]

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Главная", item: siteUrl },
      { "@type": "ListItem", position: 2, name: "Возможности", item: `${siteUrl}/features` },
      {
        "@type": "ListItem",
        position: 3,
        name: landing.title.split("|")[0].trim(),
        item: `${siteUrl}${landing.path}`,
      },
    ],
  }

  return (
    <ErrorBoundary>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }}
      />
      <main id="main-content" className="min-h-screen">
        <PublicLandingView landing={slug} />
        <ServiceGuide slug={slug} />
      </main>
    </ErrorBoundary>
  )
}
