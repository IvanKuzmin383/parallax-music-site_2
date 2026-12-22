import type { Metadata } from "next"
import { Suspense } from "react"
import { getHeroBackgroundOgUrl } from "@/lib/hero-background"
import { PARALLAX_MARK_SRC } from "@/lib/parallax-brand"
import { ErrorBoundary } from "@/components/error-boundary"
import { HomeHero, HomePlatforms } from "@/components/home/home-hero"
import { HomeCatalog, HomeQuickLinks } from "@/components/home/home-catalog"
import { HomeExamples, HomePricingSummary, HomeProductDemos, HomeReading } from "@/components/home/home-detail-sections"
import { Reviews } from "@/components/reviews"
import styles from "@/components/home/home-showcase.module.css"

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"
const heroOgImage = getHeroBackgroundOgUrl(siteUrl)

const homeDescription =
  "Выпускайте музыку на Яндекс Музыке, VK, Spotify и других площадках. Продвижение релизов, мастеринг, AI-обложки, видео и смартлинки для артистов и лейблов."

export const metadata: Metadata = {
  title: { absolute: "Дистрибуция и продвижение музыки | Parallax Music" },
  description: homeDescription,
  alternates: { canonical: "/", languages: {} },
  openGraph: {
    type: "website",
    url: siteUrl,
    title: "Дистрибуция и продвижение музыки | Parallax Music",
    description: homeDescription,
    images: [
      {
        url: heroOgImage,
        width: 1200,
        height: 630,
        alt: "Parallax Music - дистрибуция и продвижение музыки",
      },
    ],
  },
}

export default function HomePage() {
  const organizationLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Parallax Music",
    description: homeDescription,
    url: siteUrl,
    logo: `${siteUrl}${PARALLAX_MARK_SRC}`,
    image: heroOgImage,
    sameAs: ["https://t.me/parallaxmusic_rt", "https://vk.com/parallaxmusic_releaseteam"],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      email: "parallaxmusiclabel@gmail.com",
    },
  }

  const websiteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Parallax Music",
    url: siteUrl,
    description: homeDescription,
    publisher: {
      "@type": "Organization",
      name: "Parallax Music",
      logo: {
        "@type": "ImageObject",
        url: `${siteUrl}${PARALLAX_MARK_SRC}`,
      },
    },
  }

  const navigationLd = {
    "@context": "https://schema.org",
    "@type": "SiteNavigationElement",
    name: "Основная навигация",
    url: siteUrl,
    hasPart: [
      {
        "@type": "SiteNavigationElement",
        name: "Дистрибуция",
        url: `${siteUrl}/distribution`,
        description: "Выпуск треков на 50+ площадок",
      },
      {
        "@type": "SiteNavigationElement",
        name: "Инструменты",
        url: `${siteUrl}/features`,
        description: "Мастеринг, смартлинки, обложки, видео и сниппеты",
      },
      {
        "@type": "SiteNavigationElement",
        name: "Продвижение",
        url: `${siteUrl}/promotion`,
        description: "Продвижение релизов",
      },
      {
        "@type": "SiteNavigationElement",
        name: "Тарифы",
        url: `${siteUrl}/pricing`,
        description: "Тарифы дистрибуции музыки",
      },
    ],
  }

  return (
    <ErrorBoundary>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(navigationLd) }}
      />
      <main id="main-content" className={`${styles.page} min-h-screen`}>
        <div className={styles.firstScreen}>
          <div className={`sl-film-grain ${styles.grain}`} aria-hidden="true" />
          <div className={styles.homeWidth}>
            <HomeHero />
            <HomeQuickLinks />
            <dl aria-label="Parallax Music в цифрах" className={styles.homeStats}>
              <div>
                <dt>Артистов и лейблов выпустили релиз или заказали услугу</dt>
                <dd>2 000+</dd>
              </div>
              <div>
                <dt>Выпущенных треков</dt>
                <dd>5 000+</dd>
              </div>
              <div>
                <dt>Музыкальных площадок</dt>
                <dd>50+</dd>
              </div>
            </dl>
            <HomePlatforms />
          </div>
        </div>
        <div className="mx-auto max-w-[1320px] px-4 pb-14 sm:px-7 sm:pb-20 lg:px-10">
          <div className="mt-8 space-y-12 sm:mt-12 sm:space-y-16">
            <HomeCatalog />
            <HomeExamples />
            <HomeProductDemos />
            <HomePricingSummary />
            <Reviews compact />
            <Suspense>
              <HomeReading />
            </Suspense>
          </div>
        </div>
      </main>
    </ErrorBoundary>
  )
}
