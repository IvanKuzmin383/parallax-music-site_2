"use client"

import { useEffect, useMemo } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Megaphone } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CabinetCatalogCard, cabinetCatalogGridClass } from "@/components/cabinet/shared/catalog-card"
import { PageHeader } from "@/components/cabinet/shared/page-header"
import { SERVICES_CATALOG } from "@/lib/cabinet/services-catalog"

const PROMOTION_ICONS: Partial<Record<string, string>> = {
  "vk-ads": "/marketing/home-icons/vk-music.webp",
  "yandex-ads": "/marketing/home-icons/yandex-direct.webp",
  playlists: "/marketing/home-icons/yandex-music.webp",
  tiktok: "/marketing/home-icons/influencer-promotion.webp",
  radio: "/marketing/home-icons/radio-promotion.webp",
  "business-music": "/marketing/home-icons/business-music.webp",
}

export default function PromotionPage() {
  const router = useRouter()

  useEffect(() => {
    fetch("/api/cabinet/tracks", { credentials: "include" }).then((res) => {
      if (res.status === 401) {
        router.replace("/cabinet")
      }
    })
  }, [router])

  const services = useMemo(
    () => SERVICES_CATALOG.filter((s) => s.category === "promotion"),
    [],
  )

  return (
    <div className="w-full max-w-none space-y-6">
      <PageHeader
        title="Продвижение"
        description="Реклама, плейлисты, радио и другие услуги для роста прослушиваний"
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/cabinet/orders">Заказы</Link>
        </Button>
      </PageHeader>

      <div className={cabinetCatalogGridClass}>
        {services.map((service) => (
          <CabinetCatalogCard
            key={service.slug}
            href={service.href}
            title={service.title}
            description={service.shortDescription}
            icon={PROMOTION_ICONS[service.slug] ?? Megaphone}
            price={service.priceLabel}
            soon={service.comingSoon}
          />
        ))}
      </div>
    </div>
  )
}
