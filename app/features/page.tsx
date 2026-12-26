import { HERO_BACKGROUND } from "@/lib/hero-background"
import type { Metadata } from "next"
import Link from "next/link"
import { ErrorBoundary } from "@/components/error-boundary"
import { Button } from "@/components/ui/button"
import { FeaturesCatalog } from "@/components/marketing/features-catalog"

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"

const title = "Инструменты для музыкантов онлайн - мастеринг, обложки и видео | Parallax Music"
const description =
  "Бесплатная проверка релиза, обрезка музыки, смена тональности, BPM, расчёт дилея и роялти. Мастеринг, AI-обложки, сниппеты и продвижение в Parallax Music."

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/features" },
  openGraph: { images: [HERO_BACKGROUND.jpg], type: "website", url: `${siteUrl}/features`, title, description },
}

export default function FeaturesPage() {
  return (
    <ErrorBoundary>
      <main id="main-content" className="min-h-screen">
        <div className="mx-auto w-full max-w-[1180px] space-y-10 px-4 pb-20 pt-28 sm:px-6 md:pt-32 lg:px-8">
          <header className="max-w-3xl space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Возможности
            </p>
            <h1 className="text-[2.15rem] font-bold leading-[1.1] tracking-tight sm:text-[2.75rem] md:text-[3.25rem]">
              Инструменты <span className="text-primary">для музыкантов</span>
            </h1>
            <p className="text-[15px] leading-relaxed text-muted-foreground md:text-base">
              Без регистрации можно проверить имя артиста, подобрать тональность и подготовить файлы к выпуску.
              В кабинете доступны мастеринг, оформление обложки и заказы на видео.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild className="h-11 min-h-11 px-5">
                <Link href="#free-tools">Бесплатные инструменты</Link>
              </Button>
              <Button asChild variant="outline" className="h-11 min-h-11 px-5">
                <Link href="/tools/release-check">Проверить релиз</Link>
              </Button>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Можно также <Link className="underline underline-offset-4" href="/tools/slowed-reverb">замедлить трек и добавить реверберацию</Link>
              {" "}или <Link href="/stihi" className="underline underline-offset-4">заказать песню на свои стихи</Link>.
            </p>
          </header>

          <FeaturesCatalog />
        </div>
      </main>
    </ErrorBoundary>
  )
}
