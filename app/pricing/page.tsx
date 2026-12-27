import { HERO_BACKGROUND } from "@/lib/hero-background"
import type { Metadata } from "next"
import { ErrorBoundary } from "@/components/error-boundary"
import { Pricing } from "@/components/pricing"
import { FaqSection } from "@/components/faq-section"
import { Contact } from "@/components/contact"
import { PricingExamples } from "./pricing-examples"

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
        <PricingExamples />
        <FaqSection />
        <Contact />
      </main>
    </ErrorBoundary>
  )
}
