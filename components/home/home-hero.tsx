"use client"

import Image from "next/image"
import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { trackGoal } from "@/lib/analytics"
import styles from "./home-showcase.module.css"

const platforms = [
  { name: "Яндекс Музыка", image: "/platforms/yandex.svg" },
  { name: "VK Музыка", image: "/platforms/vk.svg" },
  { name: "Apple Music", icon: styles.appleLogo },
  { name: "YouTube Music", icon: styles.youtubeLogo },
  { name: "Звук", icon: styles.zvukLogo },
]

export function HomeHero() {
  return (
    <section className={styles.hero} aria-labelledby="home-title">
      <div className={styles.heroArtwork} aria-hidden="true">
        <span className={styles.heroPlate} />
        <span className={styles.heroPlate} />
      </div>
      <div className={styles.heroCopy}>
        <h1 id="home-title" className="text-3xl font-semibold leading-tight tracking-tight md:text-[2.625rem]">
          <span className="block">Дистрибуция и</span>{" "}
          <span className="block">продвижение музыки<span className="text-[#ff4a56]">.</span></span>
        </h1>
        <p className={`${styles.heroDescription} text-base font-normal leading-relaxed text-[#bcbcc4]`}>
          Выпускайте треки на музыкальных площадках,<br className="hidden xl:block" />{" "}
          продвигайте релизы и управляйте своим музыкальным проектом.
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
          <Link
            href="#services"
            onClick={() => trackGoal("cta_features_click", { location: "hero" })}
            className={`${styles.heroButton} ${styles.secondaryAction}`}
          >
            Все возможности <ChevronRight aria-hidden />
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
              {platforms.map(({ name, image, icon }) => (
                <li key={name} className={styles.platform}>
                  {image ? (
                    <Image unoptimized src={image} alt="" width={44} height={44} className={styles.platformIcon} />
                  ) : (
                    <span className={`${styles.platformIcon} ${icon}`} aria-hidden="true" />
                  )}
                  {name}
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </div>
  )
}
