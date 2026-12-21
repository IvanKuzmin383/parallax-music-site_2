import Link from "next/link"
import {
  ArrowDown, ArrowRight, AudioLines, BarChart3, Building2, Captions, Clapperboard,
  Disc3, Film, Gauge, Headphones, ImageIcon, Layers3, Link2, Megaphone, Mic2,
  Music2, Radio, Scissors, Search, Smartphone, Sparkles, Upload, Wallet, type LucideIcon,
} from "lucide-react"
import { PUBLIC_LANDINGS, SLOWED_REVERB_PUBLIC } from "@/lib/marketing/public-landings"
import { PARALLAX_TELEGRAM_URL } from "@/lib/parallax-contacts"
import styles from "./home-showcase.module.css"

type Service = { title: string; href: string; icon: LucideIcon; description?: string }
type Direction = {
  id: string
  title: string
  action: string
  href: string
  icon: LucideIcon
  intro: string
  summary: string
  services: Service[]
}

export const HOME_DIRECTIONS = [
  {
    id: "music-distribution",
    title: "Дистрибуция музыки",
    action: "Выпустить музыку",
    href: "/distribution",
    icon: Upload,
    intro: "Выпустите сингл, EP или альбом на стримингах.",
    summary: "Доставляем релизы на площадки. Статусы, прослушивания и роялти видны в кабинете.",
    services: [
      { title: "Выпуск треков", href: "/distribution", icon: Disc3, description: "Дистрибуция на Яндекс Музыку, VK и другие площадки" },
      { title: "Дистрибуция клипов", href: "/features/music-video", icon: Film, description: "Отправьте готовый клип на площадки" },
      { title: "Аналитика и роялти", href: "/distribution#analytics", icon: BarChart3 },
      { title: "Тарифы", href: "/pricing", icon: Wallet, description: "Подписка или разовая оплата за треки" },
    ],
  },
  {
    id: "music-promotion",
    title: "Продвижение музыки",
    action: "Продвинуть релиз",
    href: "/promotion",
    icon: Megaphone,
    intro: "Реклама, плейлисты, радио и размещения у блогеров.",
    summary: "Выберите канал продвижения. Заказать услугу можно и для релиза другого дистрибьютора.",
    services: [
      { title: "Реклама в VK Музыке", href: PUBLIC_LANDINGS["vk-ads"].path, icon: Megaphone },
      { title: "Плейлисты Яндекс Музыки", href: PUBLIC_LANDINGS["yandex-playlists"].path, icon: Music2 },
      { title: "Яндекс Директ", href: PUBLIC_LANDINGS["yandex-direct"].path, icon: Search },
      { title: "Ротация на радио", href: PUBLIC_LANDINGS.radio.path, icon: Radio, description: "Подадим трек на радиостанции" },
      { title: "Продвижение у блогеров", href: PUBLIC_LANDINGS["tiktok-shorts"].path, icon: Smartphone },
      { title: "Музыка для бизнеса", href: "/features/business-music", icon: Building2, description: "Фоновое воспроизведение в заведениях" },
    ],
  },
  {
    id: "artist-tools",
    title: "Инструменты для артистов",
    action: "Инструменты для артистов",
    href: "/features",
    icon: Layers3,
    intro: "Мастеринг, обложки, видео, тексты и смартлинки.",
    summary: "Подготовьте звук, обложку и видео или соберите страницу со ссылками на релиз.",
    services: [
      { title: "Мастеринг онлайн", href: "/features/online-mastering", icon: Headphones, description: "Настройте звук и скачайте WAV" },
      { title: "AI-мастеринг на заказ", href: PUBLIC_LANDINGS["ai-mastering"].path, icon: AudioLines },
      { title: "AI-обложки", href: PUBLIC_LANDINGS["ai-covers"].path, icon: ImageIcon },
      { title: "Вертикальные видео", href: PUBLIC_LANDINGS["vertical-videos"].path, icon: Smartphone, description: "Монтаж готовых роликов под трек" },
      { title: "Видеошоты", href: PUBLIC_LANDINGS["video-shots"].path, icon: Clapperboard, description: "Анимация в плеере Яндекс Музыки" },
      { title: "Смартлинки", href: "/prllx", icon: Link2, description: "Одна ссылка на все площадки" },
      { title: "Синхронизация текста", href: PUBLIC_LANDINGS["lyrics-sync"].path, icon: Captions },
      { title: "Сниппеты", href: "/features/snippets", icon: Scissors },
      { title: "Slowed / Reverb / Nightcore", href: SLOWED_REVERB_PUBLIC.path, icon: Gauge },
      { title: "Генерация музыки", href: "/features/music-generation", icon: Sparkles },
    ],
  },
] satisfies Direction[]

export function HomeQuickLinks() {
  return (
    <nav aria-label="Направления" className="grid gap-3 md:grid-cols-3">
      {HOME_DIRECTIONS.map(({ id, action, intro, icon: Icon }) => (
        <Link key={id} href={`#${id}`} className={`${styles.card} group flex items-start gap-4 p-4 sm:p-5`}>
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-[#f86670]">
            <Icon className="size-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold leading-tight">{action}</span>
            <span className="mt-1.5 block text-sm leading-snug text-muted-foreground">{intro}</span>
          </span>
          <ArrowDown className="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-[#f86670]" aria-hidden />
        </Link>
      ))}
    </nav>
  )
}

export function HomeCatalog() {
  return (
    <div id="services" className="scroll-mt-24 space-y-12 sm:space-y-16">
      {HOME_DIRECTIONS.map((section) => (
        <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="scroll-mt-24">
          <div className={`${styles.sectionBanner} ${styles[section.id]} rounded-2xl border border-white/[0.07]`}>
            <div className="relative grid items-end gap-4 p-5 sm:p-7 lg:grid-cols-[1fr_0.85fr_auto]">
              <h2 id={`${section.id}-title`} className="max-w-[13ch] text-balance text-3xl font-semibold leading-[1.05] tracking-tight sm:text-4xl lg:text-5xl">
                {section.title}
              </h2>
              <p className="max-w-sm text-sm leading-relaxed text-neutral-300">{section.summary}</p>
              <Link href={section.href} className="inline-flex w-fit items-center gap-2 text-sm font-medium hover:text-[#f86670]">
                {section.id === "artist-tools" ? "Все инструменты" : "О разделе"} <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          </div>
          <ul className="relative mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {section.services.map(({ title, href, icon: Icon, description }) => (
              <li key={href} className="min-w-0">
                <Link href={href} className={`${styles.card} group flex h-full flex-col gap-3 p-3.5 sm:p-4`}>
                  <span className="flex items-center justify-between gap-2">
                    <Icon className="size-5 shrink-0 text-[#f86670]" aria-hidden />
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-[#f86670]" aria-hidden />
                  </span>
                  <span className="flex flex-col gap-1">
                    <span className="text-sm font-semibold leading-snug sm:text-[15px]">{title}</span>
                    {description && <span className="text-xs leading-relaxed text-muted-foreground">{description}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {section.id === "music-promotion" && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-1 text-sm">
              <p className="text-muted-foreground">Не знаете, что подойдёт вашему релизу?</p>
              <a href={PARALLAX_TELEGRAM_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 hover:text-[#f86670]">
                Обсудить продвижение <Mic2 className="size-4" aria-hidden />
              </a>
            </div>
          )}
        </section>
      ))}
    </div>
  )
}
