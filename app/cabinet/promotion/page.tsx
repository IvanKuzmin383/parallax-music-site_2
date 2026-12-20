"use client"

import { useEffect, useMemo } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Building2, ListMusic, Megaphone, Radio, Search, Video } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CabinetCatalogCard, cabinetCatalogGridClass } from "@/components/cabinet/shared/catalog-card"
import { PageHeader } from "@/components/cabinet/shared/page-header"
import { SERVICES_CATALOG } from "@/lib/cabinet/services-catalog"

const PROMOTION_ICONS: Record<string, typeof Megaphone> = {
  "vk-ads": Megaphone,
  "yandex-ads": Search,
  playlists: ListMusic,
  tiktok: Video,
  radio: Radio,
  "business-music": Building2,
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
