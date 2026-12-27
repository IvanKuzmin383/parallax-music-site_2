import { HERO_BACKGROUND } from "@/lib/hero-background"
import { ServiceGuide } from "@/components/marketing/service-guide"
import type { Metadata } from "next"
import { formatRub, getServicePriceRub } from "@/lib/service-prices"
import { AI_TRACKS_PRICE_RUB } from "@/lib/ai-tracks-config"
import { notFound } from "next/navigation"
import { ErrorBoundary } from "@/components/error-boundary"
import { PublicLandingView } from "@/components/marketing/public-landing-view"
import { isFeatureLandingSlug, PUBLIC_LANDINGS } from "@/lib/marketing/public-landings"
import { EXTRA_SERVICE_PAGES, isExtraServiceSlug } from "@/lib/marketing/extra-service-pages"
import Link from "next/link"
import { ArrowLeft, ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ToolPreview } from "@/components/marketing/tool-previews"
import styles from "@/components/marketing/tool-hero.module.css"
import { MAX_CABINET_WAV_MB } from "@/lib/cabinet-wav-upload-limits"
import { TOOLS_MASTERING_FILE_TTL_DAYS } from "@/lib/tools-mastering-pricing"

/** Лендинги читают searchParams (возврат с оплаты в кабинете) - без dynamic контент не попал бы в SSR. */
export const dynamic = "force-dynamic"

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"

type PageProps = {
  params: Promise<{ slug: string }>
}

function featureInfo(slug: string) {
  if (isExtraServiceSlug(slug)) return EXTRA_SERVICE_PAGES[slug]
  return isFeatureLandingSlug(slug) ? PUBLIC_LANDINGS[slug] : null
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const landing = featureInfo(slug)
  if (!landing) return {}
  const path = `/features/${slug}`
  const { title, description } = landing
  return {
    title: isExtraServiceSlug(slug) ? title : { absolute: title },
    description,
    alternates: { canonical: path },
    openGraph: { images: [HERO_BACKGROUND.jpg], type: "website", title, description, url: `${siteUrl}${path}` },
    twitter: { card: "summary_large_image", title, description },
  }
}

const headings = {
  "online-mastering": ["Мастеринг трека", "онлайн"],
  "ai-mastering": ["AI-мастеринг", "на заказ"],
  snippets: ["Сниппет трека", "для\u00a0Reels, Shorts и\u00a0TikTok"],
  "music-generation": ["Создание песни", "с помощью нейросети"],
  "music-video": ["Дистрибуция", "видеоклипов"],
  "business-music": ["Ваш трек в плейлистах", "«Музыки для бизнеса»"],
} as const

async function FeatureContent({ slug }: { slug: string }) {
  if (isFeatureLandingSlug(slug) && slug !== "ai-mastering") {
    return <PublicLandingView landing={slug} />
  }
  if (!isExtraServiceSlug(slug) && slug !== "ai-mastering") notFound()

  const service = slug === "ai-mastering" ? {
    cabinetPath: PUBLIC_LANDINGS[slug].cabinetPath,
    description: "Передайте микс специалисту. Он подготовит звук для стриминговых площадок, а вы скачаете готовый WAV из раздела «Заказы».",
    action: "Заказать мастеринг",
    requirements: "Подготовьте стереомикс в WAV до " + MAX_CABINET_WAV_MB + " МБ. Укажите контакт для связи и загрузите файл в кабинете.",
    terms: "Проверьте количество треков и стоимость перед оплатой с баланса. Статус обработки можно отслеживать в кабинете.",
  } : EXTRA_SERVICE_PAGES[slug]
  const [title, accent] = headings[slug]
  const cost = slug === "music-video" ? formatRub(await getServicePriceRub("music_video")) + " за клип"
    : slug === "business-music" ? formatRub(await getServicePriceRub("business_music")) + " за трек"
    : slug === "snippets" ? "Первое скачивание бесплатно, далее " + formatRub(await getServicePriceRub("tools_story_video"))
    : slug === "music-generation" ? formatRub(AI_TRACKS_PRICE_RUB) + " за запуск"
    : slug === "ai-mastering" ? formatRub(await getServicePriceRub("ai_mastering")) + " за трек"
    : "Первое скачивание WAV бесплатно"
  const terms = "terms" in service ? service.terms
    : "Каждое следующее скачивание стоит " + formatRub(await getServicePriceRub("tools_mastering")) +
      ". Сохранённый мастер можно повторно скачать в разделе «Заказы» в течение " + TOOLS_MASTERING_FILE_TTL_DAYS + " дней."

  return (
    <div data-page-width data-page-start="nav" className={styles.wrap}>
      <Link href="/features" className={styles.back}><ArrowLeft size={16} />Все инструменты</Link>
      <div className={styles.hero}>
        <header>
          <h1>{title} <span>{accent}</span></h1>
          <p className={styles.lead}>{service.description}</p>
          <div className={styles.price}>{cost}</div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button asChild size="lg">
              <Link href={`/cabinet?next=${encodeURIComponent(service.cabinetPath)}`}>{service.action}<ArrowRight /></Link>
            </Button>
            {slug === "ai-mastering" && (
              <Link className="text-sm font-medium hover:underline" href={`/cabinet?tab=register&next=${encodeURIComponent(service.cabinetPath)}`}>Создать кабинет</Link>
            )}
            {slug === "online-mastering" && (
              <Link className="text-sm font-medium hover:underline" href="/features/ai-mastering">Заказать у специалиста</Link>
            )}
          </div>
        </header>
        <ToolPreview slug={slug} />
      </div>
      <div className={styles.details}>
        <section>
          <h2>Что понадобится</h2>
          <p>{service.requirements}</p>
        </section>
        <section>
          <h2>{slug === "online-mastering" ? "Скачивание мастера" : "Условия"}</h2>
          <p>{terms}</p>
        </section>
      </div>
    </div>
  )
}

export default async function FeaturePage({ params }: PageProps) {
  const { slug } = await params
  const landing = featureInfo(slug)
  if (!landing) notFound()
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
        item: `${siteUrl}/features/${slug}`,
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
        <FeatureContent slug={slug} />
        <ServiceGuide slug={slug} />
      </main>
    </ErrorBoundary>
  )
}
