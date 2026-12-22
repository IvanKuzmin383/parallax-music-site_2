"use client"

import Image from "next/image"
import Link from "next/link"
import { ChevronRight } from "lucide-react"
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

export function HomeHero() {
  return (
    <section className={styles.hero} aria-labelledby="home-title">
      <div className={styles.heroArtwork} aria-hidden="true" />
      <div className={styles.heroCopy}>
        <h1 id="home-title" className={styles.heroTitle}>
          <span className="block">Выпустите релиз.</span>{" "}
          <span className="block">Продвигайте его дальше.</span>
        </h1>
        <p className={`${styles.heroDescription} text-base font-normal leading-relaxed text-[#bcbcc4]`}>
          Дистрибуция, продвижение релизов и инструменты для артистов и лейблов в одном кабинете.
        </p>
        <div className={styles.heroActions}>
          <Link
            href="/cabinet?tab=register"
            prefetch={false}
            onClick={() => trackGoal("cta_register_click", { location: "hero" })}
            className={`${styles.heroButton} ${styles.primaryAction}`}
          >
            Начать работу <ChevronRight aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  )
}

export function HomePlatforms() {
  return (
    <div className={styles.platforms}>
      <div className={styles.platformViewport}>
        <div className={styles.platformTrack}>
          {[0, 1].map((copy) => (
            <ul
              key={copy}
              className={styles.platformList}
              aria-label={copy === 0 ? "Музыкальные площадки" : undefined}
              aria-hidden={copy === 1 ? true : undefined}
            >
              {platforms.map(({ name, image, icon, wordmark, bounds }) => (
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
            </ul>
          ))}
        </div>
      </div>
    </div>
  )
}
