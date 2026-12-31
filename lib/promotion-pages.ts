export const PROMOTION_SLUGS = [
  "first-listeners",
  "yandex-playlists",
  "vk-ads",
  "yandex-direct",
  "tiktok-shorts",
] as const

export type PromotionSlug = (typeof PROMOTION_SLUGS)[number]

export function isPromotionSlug(value: string): value is PromotionSlug {
  return (PROMOTION_SLUGS as readonly string[]).includes(value)
}

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"

export type PromotionSeo = {
  title: string
  description: string
  keywords: string[]
}

export const PROMOTION_SEO: Record<"hub" | PromotionSlug, PromotionSeo> = {
  hub: {
    title: "Продвижение музыки для артистов - плейлисты, реклама, TikTok | Parallax Music",
    description:
      "Сравните рекламу в VK и Яндекс Директе, размещение в плейлистах Яндекс Музыки, радио и ролики у блогеров. Подберите бюджет и составьте план на 30 дней.",
    keywords: [
      "продвижение музыки",
      "продвижение релиза",
      "музыкальный маркетинг",
      "Parallax Music",
      "продвижение артиста",
    ],
  },
  "first-listeners": {
    title: "Продвижение трека - привлечь первых слушателей | Parallax Music",
    description:
      "Как привлечь первых слушателей после выхода трека. Подготовьте фрагмент для анонса, проверьте ссылки на песню и сравните результаты первых публикаций.",
    keywords: [
      "продвижение трека",
      "первые слушатели",
      "прослушивания",
      "продвижение релиза",
      "Parallax Music",
    ],
  },
  "yandex-playlists": {
    title: "Размещение в плейлистах Яндекс Музыки - продвижение релиза | Parallax Music",
    description:
      "Выберите пользовательские плейлисты Яндекс Музыки на PlaylistHub. Сравните цены и скидки, посмотрите пример расчёта для одного трека и проверьте размещение.",
    keywords: [
      "плейлисты Яндекс Музыки",
      "размещение в плейлистах",
      "продвижение Яндекс Музыка",
      "прослушивания",
      "Parallax Music",
    ],
  },
  "vk-ads": {
    title: "Реклама трека в VK Музыке через VK Рекламу | Parallax Music",
    description:
      "Как запустить рекламу трека в VK Музыке, разделить расходы на работу команды и показы, протестировать аудитории и сравнить стоимость перехода.",
    keywords: [
      "VK Реклама",
      "продвижение VK Музыка",
      "реклама музыки ВКонтакте",
      "таргетинг музыка",
      "Parallax Music",
    ],
  },
  "yandex-direct": {
    title: "Яндекс Директ для музыкантов - реклама релизов и концертов | Parallax Music",
    description:
      "Настройка Яндекс Директа для музыкантов. Выберите страницу для рекламы релиза или концерта, укажите города и бюджет, согласуйте объявления с командой.",
    keywords: [
      "Яндекс Директ музыка",
      "реклама релиза",
      "продвижение трека",
      "таргетированная реклама",
      "Parallax Music",
    ],
  },
  "tiktok-shorts": {
    title: "Продвижение музыки у блогеров в TikTok и Shorts | Parallax Music",
    description:
      "Как заказать ролики у блогеров под ваш трек, выбрать фрагмент песни, согласовать сроки и проверить публикации в TikTok, Reels и Shorts.",
    keywords: [
      "TikTok продвижение музыки",
      "YouTube Shorts музыка",
      "вертикальное видео",
      "вирусный охват",
      "Parallax Music",
    ],
  },
}

export function promotionCanonical(path: string): string {
  return path.startsWith("/") ? path : `/${path}`
}

export function promotionOgUrl(path: string): string {
  const canonical = promotionCanonical(path)
  return `${siteUrl}${canonical}`
}
