import Image from "next/image"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { PUBLIC_LANDINGS } from "@/lib/marketing/public-landings"
import { HomePlatforms } from "./home-hero"
import styles from "./home-showcase.module.css"

type Service = {
  title: string
  href: string
  description: string
  icon: string
}

const distribution = [
  { title: "Выпуск музыки", href: "/distribution", icon: "/marketing/home-icons/music-release.webp", description: "Дистрибуция синглов, EP и альбомов на 50+ площадок" },
  { title: "Дистрибуция видеоклипов", href: "/features/music-video", icon: "/marketing/home-icons/music-videos.webp", description: "Публикация клипов на видеоплощадках и в музыкальных сервисах" },
  { title: "Статистика и роялти", href: "/distribution#analytics", icon: "/marketing/home-icons/analytics-royalties.webp", description: "Прослушивания, отчёты и начисления по релизам в кабинете" },
  { title: "Тарифы", href: "/pricing", icon: "/marketing/home-icons/pricing.webp", description: "Подписка или разовая оплата за нужное количество треков" },
] satisfies Service[]

const promotion = [
  { title: "Реклама в VK Музыке", href: PUBLIC_LANDINGS["vk-ads"].path, icon: "/marketing/home-icons/vk-music.webp", description: "Настроим рекламу релиза на аудиторию, которой близка ваша музыка" },
  { title: "Плейлисты Яндекс Музыки", href: PUBLIC_LANDINGS["yandex-playlists"].path, icon: "/marketing/home-icons/yandex-music.webp", description: "Подберите подходящие плейлисты для своего трека" },
  { title: "Яндекс Директ", href: PUBLIC_LANDINGS["yandex-direct"].path, icon: "/marketing/home-icons/yandex-direct.webp", description: "Запустим рекламную кампанию для релиза, концерта или проекта" },
  { title: "Ротация на радио", href: PUBLIC_LANDINGS.radio.path, icon: "/marketing/home-icons/radio-promotion.webp", description: "Подадим трек на рассмотрение радиостанциям" },
  { title: "Продвижение у блогеров", href: PUBLIC_LANDINGS["tiktok-shorts"].path, icon: "/marketing/home-icons/influencer-promotion.webp", description: "Познакомьте слушателей с треком через короткие видео" },
  { title: "Музыка для бизнеса", href: "/features/business-music", icon: "/marketing/home-icons/business-music.webp", description: "Подайте трек для фоновых плейлистов в кафе, магазинах и других заведениях" },
] satisfies Service[]

const tools = [
  { title: "Мастеринг онлайн", href: "/features/online-mastering", icon: "/marketing/home-icons/mastering.webp", description: "Настройте звук и скачайте мастер в WAV" },
  { title: "AI-обложки", href: PUBLIC_LANDINGS["ai-covers"].path, icon: "/marketing/home-icons/ai-covers.webp", description: "Создайте обложку для сингла или альбома" },
  { title: "Вертикальные видео", href: PUBLIC_LANDINGS["vertical-videos"].path, icon: "/marketing/home-icons/vertical-video.webp", description: "Закажите монтаж ролика для соцсетей" },
  { title: "Видеошоты", href: PUBLIC_LANDINGS["video-shots"].path, icon: "/marketing/home-icons/videoshots.webp", description: "Добавьте анимацию в плеер Яндекс Музыки" },
  { title: "Смартлинки", href: "/prllx", icon: "/marketing/home-icons/smartlinks.webp", description: "Бесплатно для релизов через Parallax Music с начала модерации" },
  { title: "Синхронизация текста", href: PUBLIC_LANDINGS["lyrics-sync"].path, icon: "/marketing/home-icons/lyrics-sync.webp", description: "Синхронизируйте строки с музыкой в VK и Apple Music" },
  { title: "Сниппеты", href: "/features/snippets", icon: "/marketing/home-icons/snippet.webp", description: "Соберите короткое видео с обложкой и фрагментом трека" },
] satisfies Service[]

function ServiceGrid({ services, className }: { services: Service[]; className: string }) {
  return (
    <ul className={className}>
      {services.map(({ title, href, icon, description }) => (
        <li key={href} data-home-reveal="up">
          <Link href={href} className={styles.serviceCard}>
            <span className={styles.serviceIcon}>
              <Image src={icon} alt="" width={32} height={32} unoptimized />
            </span>
            <strong>{title}</strong>
            <p>{description}</p>
            <ArrowRight className={`${styles.arrow} ${styles.cardArrow}`} aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  )
}

export function HomeCatalog() {
  return (
    <div id="services" className={styles.anchor}>
      <section id="music-distribution" className={`${styles.screen} ${styles.distribution}`} aria-labelledby="home-distribution">
        <div className={`${styles.width} ${styles.distributionLayout}`}>
          <div className={styles.distributionIntro} data-home-reveal="up">
            <h2 id="home-distribution" className={styles.heading}>Дистрибуция<br />{" "}музыки</h2>
            <p className={styles.lead}>Выпускайте музыку и клипы на цифровых площадках, отслеживайте статистику и получайте роялти</p>
            <Link href="/cabinet?tab=register&next=%2Fcabinet%2Fupload" prefetch={false} className={`${styles.button} ${styles.primaryAction}`}>
              Выпустить музыку <ArrowRight aria-hidden />
            </Link>
            <HomePlatforms compact />
          </div>
          <ul className={styles.distributionServices}>
            {distribution.map(({ title, href, icon, description }) => (
              <li key={href} data-home-reveal="side">
                <Link href={href} className={styles.distributionLink}>
                  <span className={styles.serviceIcon}>
                    <Image src={icon} alt="" width={64} height={64} unoptimized />
                  </span>
                  <span><strong>{title}</strong><span>{description}</span></span>
                  <ArrowRight className={styles.arrow} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="music-promotion" className={`${styles.screen} ${styles.promotion}`} aria-labelledby="home-promotion">
        <div className={styles.width}>
          <div className={styles.screenIntro} data-home-reveal="up">
            <h2 id="home-promotion" className={styles.heading}>Продвижение музыки</h2>
            <p className={styles.lead}>Помогите слушателям найти ваш релиз через рекламу, плейлисты, радио и короткие видео</p>
          </div>
          <ServiceGrid services={promotion} className={styles.promotionGrid} />
        </div>
      </section>

      <section id="artist-tools" className={`${styles.screen} ${styles.tools}`} aria-labelledby="home-tools">
        <div className={styles.width}>
          <div className={styles.titleRow} data-home-reveal="up">
            <div className={styles.screenIntro}>
              <h2 id="home-tools" className={styles.heading}>Инструменты для артистов</h2>
              <p className={styles.lead}>Подготовьте звук, обложку и видео, оформите релиз и поделитесь им со слушателями</p>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              <Link href="/features#free-tools" className={styles.textLink}>Бесплатные инструменты <ArrowRight className={styles.arrow} aria-hidden /></Link>
              <Link href="/features" className={styles.textLink}>Все инструменты <ArrowRight className={styles.arrow} aria-hidden /></Link>
            </div>
          </div>
          <ServiceGrid services={tools} className={styles.toolsGrid} />
        </div>
      </section>
    </div>
  )
}
