import { HERO_BACKGROUND } from "@/lib/hero-background"
import type { Metadata } from "next"
import { PrllxLanding } from "@/components/prllx/prllx-landing"
import { formatRub, getServicePriceRub } from "@/lib/service-prices"
import { getConfiguredSmartlinkOrigin } from "@/lib/smartlink-public-origin"

export const dynamic = "force-dynamic"

const smartlinkOrigin = getConfiguredSmartlinkOrigin() || "https://prllx.link"

export const metadata: Metadata = {
  title: "prllx.link - смартлинки для музыки",
  description:
    "Соберите ссылки на музыкальные площадки на одной странице. Для релизов через Parallax Music смартлинк бесплатный с начала модерации. Для остальных релизов публикация платная.",
  alternates: {
    canonical: smartlinkOrigin,
  },
  openGraph: {
    images: [HERO_BACKGROUND.jpg],
    title: "prllx.link - смартлинки для музыки",
    description:
      "Один адрес - все стриминги. Стиль как у релиза. Создайте смартлинк в кабинете Parallax Music.",
    url: smartlinkOrigin,
    siteName: "prllx.link",
    type: "website",
  },
  twitter: {
    images: [HERO_BACKGROUND.jpg],
    card: "summary_large_image",
    title: "prllx.link - смартлинки для музыки",
    description: "Короткий линк на все площадки. Конструктор оформлений Parallax Music.",
  },
  robots: {
    index: true,
    follow: true,
  },
}

export default async function PrllxLandingPage() {
  const price = await getServicePriceRub("tools_smartlink").then(formatRub).catch((error) => {
    console.error("[prllx] Не удалось загрузить цену смартлинка", error)
    return null
  })
  return <PrllxLanding price={price} />
}
