import Link from "next/link"
import Image from "next/image"
import { getHeroBackgroundOgUrl } from "@/lib/hero-background"
import { getPublishedArticlePreviews } from "@/lib/articles"
import { ArticleCard } from "./components/article-card"
import type { Metadata } from "next"
import { ErrorBoundary } from "@/components/error-boundary"

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"
const title = "Блог для артистов о выпуске и продвижении музыки"
const description = "Как подготовить первый релиз, выпустить трек в Яндекс Музыке, перенести каталог и продвигать песни. Инструкции для артистов и лейблов Parallax Music."

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/blog" },
  openGraph: { type: "website", url: "/blog", title, description, images: [getHeroBackgroundOgUrl(siteUrl)] },
}

const guides = [
  { slug: "kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah", icon: "music-release", label: "Выпустить первый трек" },
  { slug: "kak-vylozhit-pesnyu-v-yandeks-muzyku", icon: "yandex-music", label: "Попасть в Яндекс Музыку" },
  { slug: "kak-vypustit-ai-muzyku-na-ploschadki-i-mozhno-li-eyo-monetizirovat", icon: "music-generation", label: "Выпустить песню с ИИ" },
]

export const dynamic = "force-dynamic"
export const revalidate = 0

export default async function BlogPage() {
  const articles = await getPublishedArticlePreviews()
  const publishedGuides = guides.filter((guide) => articles.some(({ slug }) => slug === guide.slug))

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Главная",
        item: siteUrl,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Блог",
        item: `${siteUrl}/blog`,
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
        <div className="mx-auto w-full max-w-[1180px] space-y-10 px-4 pb-20 pt-28 sm:px-6 md:pt-32 lg:px-8">
          <header className="max-w-3xl space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Блог
            </p>
            <h1 className="text-[2.15rem] font-bold leading-[1.1] tracking-tight sm:text-[2.75rem] md:text-[3.25rem]">
              Блог для артистов <span className="text-primary">и лейблов</span>
            </h1>
            <p className="text-[15px] leading-relaxed text-muted-foreground md:text-base">
              Пошаговые инструкции по выпуску музыки, переносу каталога и продвижению релизов
            </p>
          </header>

          {publishedGuides.length > 0 && (
            <nav aria-label="С чего начать" className="grid gap-3 md:grid-cols-3">
              {publishedGuides.map(({ slug, icon, label }) => (
                <Link key={slug} href={"/blog/" + slug} className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 font-semibold transition-colors hover:bg-white/10">
                  <Image src={"/marketing/home-icons/" + icon + ".webp"} alt="" width={48} height={48}
                    className="h-12 w-12 shrink-0 motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105" />
                  {label}
                  <span className="ml-auto text-primary" aria-hidden>→</span>
                </Link>
              ))}
            </nav>
          )}

          {articles.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-muted-foreground">Статей пока нет. Загляните позже!</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {articles.map((article) => (
                <ArticleCard key={article.id} article={article} />
              ))}
            </div>
          )}
        </div>
      </main>
    </ErrorBoundary>
  )
}
