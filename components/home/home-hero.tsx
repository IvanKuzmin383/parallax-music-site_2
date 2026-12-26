"use client"

import Image from "next/image"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { trackGoal } from "@/lib/analytics"
import styles from "./home-showcase.module.css"

type LogoBounds = [number, number, number, number]
const platforms: { name: string; image?: string; icon?: string; bounds?: LogoBounds; wordmark?: string }[] = [
  { name: "Яндекс Музыка", image: "/platforms/yandex.svg", bounds: [2, 2, 28, 28] },
  { name: "VK Музыка", image: "/platforms/vk.svg" },
  { name: "Apple Music", icon: styles.appleLogo },
  { name: "YouTube Music", icon: styles.youtubeLogo },
  { name: "Звук", icon: styles.zvukLogo },
  { name: "Spotify", image: "/platforms/spotify.svg", bounds: [3.6, 6.3, 17.2, 11.4] },
  { name: "Deezer", image: "/platforms/deezer.svg", bounds: [2.3, 6.3, 20.2, 11.2] },
  { name: "Amazon Music", image: "/platforms/amazon-music.svg", bounds: [3.1, 5.9, 17.8, 5.5] },
  { name: "SoundCloud", image: "/platforms/soundcloud.svg", bounds: [3.1, 8, 17.8, 8] },
  { name: "TIDAL", icon: styles.tidalLogo },
  { name: "TikTok", wordmark: "/svg logo partners/1 (5).svg", bounds: [4, 23, 102, 31] },
  { name: "Одноклассники", image: "/platforms/odnoklassniki.svg", bounds: [6.8, 3.1, 10.4, 17.8] },
  { name: "КИОН Музыка", image: "/platforms/kion.svg", bounds: [70, 51, 110, 132] },
  { name: "Wink", image: "/platforms/wink.svg", bounds: [4.1, 1.9, 16, 21.2] },
]

function logoView(src: string, bounds?: LogoBounds) {
  return bounds ? `${src}#svgView(viewBox(${bounds.join(",")}))` : src
}

const directions = [
  { title: "Дистрибуция", description: "Выпускайте музыку на площадки", href: "#music-distribution" },
  { title: "Продвижение", description: "Привлекайте новую аудиторию", href: "#music-promotion" },
  { title: "Инструменты", description: "Мастеринг, обложки и видео", href: "#artist-tools" },
]

export function HomeStartLink({ location, children }: { location: string; children: React.ReactNode }) {
  return (
    <Link
      href="/cabinet?tab=register"
      prefetch={false}
      onClick={() => trackGoal("cta_register_click", { location })}
      className={`${styles.button} ${styles.primaryAction}`}
    >
      {children} <ArrowRight aria-hidden />
    </Link>
  )
}

export function HomeHero() {
  return (
    <section className={`${styles.screen} ${styles.hero}`} aria-labelledby="home-title">
      <div className={`${styles.width} ${styles.heroContent}`}>
        <div className={styles.heroCopy}>
          <h1 id="home-title" className={styles.heroTitle}>
            Выпускайте музыку <span>Развивайте свой проект</span>
          </h1>
          <p>Дистрибуция музыки, продвижение релизов и профессиональные инструменты для артистов и лейблов</p>
          <div className={styles.heroActions}>
            <HomeStartLink location="hero">Начать работу</HomeStartLink>
            <Link href="#services" onClick={() => trackGoal("cta_features_click", { location: "hero" })} className={`${styles.button} ${styles.secondaryAction}`}>
              Все возможности <ArrowRight aria-hidden />
            </Link>
          </div>
        </div>
        <nav aria-label="Возможности Parallax Music" className={styles.directions}>
          {directions.map(({ href, title, description }) => (
            <Link key={href} href={href} className={styles.directionLink}>
              <strong>{title} <ArrowRight className={styles.arrow} aria-hidden /></strong>
              <span>{description}</span>
            </Link>
          ))}
        </nav>
        <HomePlatforms />
      </div>
    </section>
  )
}

export function HomePlatforms({ compact = false }: { compact?: boolean }) {
  const entries = compact ? platforms.slice(0, 4) : platforms

  return (
    <div className={compact ? styles.distributionPlatforms : styles.platforms}>
      <div className={styles.platformViewport}>
        <div className={styles.platformTrack}>
          {(compact ? [0] : [0, 1]).map((copy) => (
            <ul
              key={copy}
              className={styles.platformList}
              aria-label={copy === 0 ? "Музыкальные площадки" : undefined}
              aria-hidden={copy === 1 ? true : undefined}
            >
              {entries.map(({ name, image, icon, wordmark, bounds }) => (
                <li key={name} className={styles.platform}>
                  {wordmark && bounds ? (
                    <Image unoptimized src={logoView(wordmark, bounds)} alt={name} width={bounds[2]} height={bounds[3]} className={styles.platformWordmark} style={{ width: `calc(var(--wordmark-height) * ${bounds[2] / bounds[3]})` }} />
                  ) : image ? (
                    <Image unoptimized src={logoView(image, bounds)} alt="" width={44} height={44} className={styles.platformIcon} />
                  ) : (
                    <span className={`${styles.platformIcon} ${icon}`} aria-hidden="true" />
                  )}
                  {wordmark ? null : name}
                </li>
              ))}
              {compact && (
                <li className={styles.platformMore}>
                  и ещё 40+ <span className="sr-only">площадок</span>
                </li>
              )}
            </ul>
          ))}
        </div>
      </div>
    </div>
  )
}
