"use client"

import Link from "next/link"
import Image from "next/image"
import {
  ArrowUpRight,
  AudioLines,
  Captions,
  Clapperboard,
  Gauge,
  ImageIcon,
  Link2,
  Music2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  type LucideIcon,
} from "lucide-react"
import { dashboardGlassPanelClass } from "@/components/cabinet/dashboard/dashboard-glass"
import { CabinetCatalogCard, cabinetCatalogGridClass } from "@/components/cabinet/shared/catalog-card"
import { ServicePriceText } from "@/components/cabinet/shared/service-price-text"
import { cabinetAuthHref } from "@/components/cabinet/shared/service-landing-mode"
import { publicPathForCabinetPath } from "@/lib/marketing/public-landings"
import { freeTools } from "@/lib/marketing/public-tools"
import type { ServicePriceKey } from "@/lib/service-prices"
import { TOOLS_SMARTLINK_ACTIVE_DAYS } from "@/lib/tools-smartlink-pricing"
import { VERTICAL_VIDEO_PRICE_TIER_3_RUB } from "@/lib/vertical-video-pricing"
import { cn } from "@/lib/utils"

export type ToolItem = {
  id: string
  label: string
  href: string
  description: string
  icon: LucideIcon
  cabinetIcon?: string
  soon?: boolean
  priceLabel?: string
  priceKey?: ServicePriceKey
  pricePrefix?: string
}

const TOOL_SECTIONS: Array<{ title: string; items: ToolItem[] }> = [
  {
    title: "Бесплатные инструменты",
    items: freeTools.map(({ slug, label, description, icon }) => ({
      id: slug,
      label,
      description,
      href: "/tools/" + slug,
      icon: AudioLines,
      cabinetIcon: "/marketing/home-icons/" + icon + ".webp",
      priceLabel: "Бесплатно",
    })),
  },
  {
    title: "Оформление и звук",
    items: [
      {
        id: "covers",
        label: "Создание обложки",
        href: "/cabinet/design/covers",
        description: "AI-обложка для релиза",
        icon: ImageIcon,
        cabinetIcon: "/marketing/home-icons/ai-covers.webp",
        priceKey: "track_cover",
        priceLabel: "500 ₽",
      },
      {
        id: "mastering",
        label: "Онлайн-мастеринг",
        href: "/cabinet/tools/mastering",
        description: "Пресеты и параметры, 1 бесплатное скачивание",
        icon: AudioLines,
        cabinetIcon: "/marketing/home-icons/mastering.webp",
        priceKey: "tools_mastering",
        pricePrefix: "далее ",
        priceLabel: "далее 100 ₽",
      },
      {
        id: "slowed-reverb",
        label: "Slowed / Reverb / Nightcore",
        href: "/cabinet/tools/slowed-reverb",
        description: "Скорость, басы, реверб и пресеты. Полностью бесплатно",
        icon: Gauge,
        cabinetIcon: "/marketing/home-icons/audio-effects.webp",
        priceLabel: "Бесплатно",
      },
      {
        id: "smartlinks",
        label: "Смартлинки",
        href: "/cabinet/tools/smartlinks",
        description: "Для релиза через Parallax Music смартлинк бесплатный с начала модерации, даже без подписки.",
        icon: Link2,
        cabinetIcon: "/marketing/home-icons/smartlinks.webp",
        priceKey: "tools_smartlink",
        pricePrefix: "Другие релизы - ",
        priceLabel: `платная публикация на ${TOOLS_SMARTLINK_ACTIVE_DAYS} дней`,
      },
      {
        id: "snippet",
        label: "Сниппет",
        href: "/cabinet/tools/story-video",
        description: "5-30 сек для Reels / Shorts / TikTok: обложка, хук, шаблоны. 1 скачивание бесплатно",
        icon: Clapperboard,
        cabinetIcon: "/marketing/home-icons/snippet.webp",
        priceKey: "tools_story_video",
        pricePrefix: "далее ",
        priceLabel: "далее 100 ₽",
      },
      {
        id: "vertical-videos",
        label: "Вертикальные видео",
        href: "/cabinet/design/vertical-videos",
        description: "Монтаж со сток-видеорядом под трек (заказ)",
        icon: Smartphone,
        cabinetIcon: "/marketing/home-icons/vertical-video.webp",
        priceLabel: `от ${VERTICAL_VIDEO_PRICE_TIER_3_RUB.toLocaleString("ru-RU")} ₽`,
      },
      {
        id: "videoshot",
        label: "Видеошот в Яндекс Музыке",
        href: "/cabinet/design/video-shots",
        description: "Загрузим готовый ролик или создадим видеошот под ваш трек",
        icon: Sparkles,
        cabinetIcon: "/marketing/home-icons/videoshots.webp",
        priceKey: "yandex_videoshot",
        pricePrefix: "от ",
        priceLabel: "от 900 ₽",
      },
      {
        id: "lyrics-sync",
        label: "Синхронизация текста (VK, Apple Music)",
        href: "/cabinet/design/lyrics-sync",
        description: "Строки в такт вокалу - только VK Музыка и Apple Music",
        icon: Captions,
        cabinetIcon: "/marketing/home-icons/lyrics-sync.webp",
        priceKey: "lyrics_sync",
        priceLabel: "1 500 ₽",
      },
    ],
  },
  {
    title: "Контент и защита",
    items: [
      {
        id: "ai-tracks",
        label: "Генерация музыки",
        href: "/cabinet/ai/tracks",
        description: "Песни с вокалом и инструментал по вашей идее",
        icon: Music2,
        cabinetIcon: "/marketing/home-icons/music-generation.webp",
        priceLabel: "Открыть студию",
      },
      {
        id: "deposit",
        label: "Депонирование",
        href: "/cabinet/protect/deposit",
        description: "Фиксация авторства",
        icon: ShieldCheck,
        cabinetIcon: "/marketing/home-icons/copyright.webp",
        soon: true,
        priceLabel: "от 1 490 ₽",
      },
    ],
  },
]

const TOOL_ITEMS = TOOL_SECTIONS.flatMap((section) => section.items)

export const TOOL_CATALOG_HREFS: ReadonlySet<string> = new Set(TOOL_ITEMS.map((item) => item.href))

export function getToolItem(id: string): ToolItem | undefined {
  return TOOL_ITEMS.find((item) => item.id === id)
}

function ToolPrice({ item }: { item: ToolItem }) {
  if (!item.priceKey) return item.priceLabel ?? null

  const prefix = item.pricePrefix ?? ""
  const label = item.priceLabel ?? ""
  return (
    <>
      {prefix}
      <ServicePriceText priceKey={item.priceKey} fallback={label.startsWith(prefix) ? label.slice(prefix.length) : label} />
    </>
  )
}

function ToolCard({ item, href }: { item: ToolItem; href: string }) {
  const Icon = item.icon

  return (
    <Link
      href={href}
      className={cn(
        dashboardGlassPanelClass,
        "group relative flex h-full flex-col overflow-hidden p-4",
        "transition-all duration-300 ease-out",
        "motion-safe:hover:-translate-y-1.5",
        item.soon
          ? "hover:border-amber-400/45 hover:bg-amber-500/[0.06] hover:shadow-[0_14px_40px_rgba(245,158,11,0.14)]"
          : "hover:border-primary/50 hover:bg-primary/[0.08] hover:shadow-[0_14px_40px_rgba(240,31,67,0.16)]",
      )}
    >
      <div
        className="pointer-events-none absolute inset-0 -translate-x-[120%] bg-gradient-to-r from-transparent via-white/[0.07] to-transparent transition-transform duration-700 ease-out group-hover:translate-x-[120%]"
        aria-hidden
      />
      <div
        className={cn(
          "pointer-events-none absolute inset-x-6 -top-8 h-16 rounded-full blur-2xl transition-opacity duration-300",
          item.soon
            ? "bg-amber-400/25 opacity-0 group-hover:opacity-70"
            : "bg-primary/30 opacity-0 group-hover:opacity-80",
        )}
        aria-hidden
      />

      <div className="relative flex items-start justify-between gap-3">
        {item.cabinetIcon ? (
          <Image unoptimized src={item.cabinetIcon} width={60} height={60} alt=""
            className="motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:-rotate-3 motion-safe:group-hover:scale-105" />
        ) : <Icon className="size-12 text-primary" />}
        <ArrowUpRight
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-all duration-300",
            "group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
            item.soon ? "group-hover:text-amber-300" : "group-hover:text-primary",
          )}
        />
      </div>

      <div className="relative mt-3 min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium leading-snug transition-colors group-hover:text-foreground">
            {item.label}
          </p>
          {item.soon ? (
            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
              Скоро
            </span>
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground transition-colors group-hover:text-muted-foreground/90">
          {item.id === "vertical-videos" ? "Монтаж готовых видеофрагментов под ваш трек"
            : item.id === "slowed-reverb" ? "Скорость, басы, реверб и пресеты"
            : item.description}
        </p>
      </div>

      {!href.startsWith("/tools/") && (
        <div className="relative mt-3 text-sm font-medium text-primary">
          <ToolPrice item={item} />
        </div>
      )}
    </Link>
  )
}

/**
 * Каталог инструментов кабинета. На публичном сайте карточка ведёт на публичную страницу услуги,
 * а если её нет - сразу в инструмент кабинета через вход.
 */
export function ToolsCatalog({ publicLinks = false }: { publicLinks?: boolean }) {
  const hrefFor = (item: ToolItem) =>
    publicLinks && !item.href.startsWith("/tools/")
      ? (publicPathForCabinetPath(item.href) ?? cabinetAuthHref(item.href, true))
      : item.href

  const sections = publicLinks
    ? TOOL_SECTIONS.map(section => ({
        ...section,
        items: section.items[0]?.href.startsWith("/tools/")
          ? [...section.items, ...TOOL_ITEMS.filter(item => item.id === "slowed-reverb")]
          : section.items.filter(item => item.id !== "slowed-reverb" && !item.soon),
      }))
    : TOOL_SECTIONS

  return (
    <>
      {sections.map((section) => (
        <section key={section.title} id={section.items[0]?.href.startsWith("/tools/") ? "free-tools" : undefined} className="scroll-mt-24 space-y-4">
          <h2 className="text-lg font-semibold">{section.title}</h2>
          <div className={cabinetCatalogGridClass}>
            {section.items.map((item) => publicLinks ? (
              <ToolCard key={item.id} item={item} href={hrefFor(item)} />
            ) : (
              <CabinetCatalogCard
                key={item.id}
                href={item.href}
                title={item.label}
                description={item.description}
                icon={item.cabinetIcon ?? item.icon}
                soon={item.soon}
                price={item.priceKey || item.priceLabel ? <ToolPrice item={item} /> : undefined}
              />
            ))}
          </div>
        </section>
      ))}
    </>
  )
}
