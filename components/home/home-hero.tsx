"use client"

import type { CSSProperties } from "react"
import Image from "next/image"
import Link from "next/link"
import { ArrowDown, ArrowRight } from "lucide-react"
import { trackGoal } from "@/lib/analytics"
import { PARALLAX_MARK_SRC } from "@/lib/parallax-brand"
import styles from "./home-showcase.module.css"

const platforms = [
  ["Яндекс Музыка", "yandex.svg"],
  ["VK Музыка", "vk.svg"],
  ["Apple Music", "apple-music.svg"],
  ["YouTube Music", "youtube-music.svg"],
  ["Звук", "sberzvuk.svg"],
]

export function HomeHero() {
  return (
    <section className="relative overflow-hidden" aria-labelledby="home-title">
      <div className="relative isolate py-11 sm:py-16 lg:py-[5.25rem]">
        <div
          aria-hidden
          className={styles.heroMark}
          style={{ "--mark": `url("${PARALLAX_MARK_SRC}")` } as CSSProperties}
        />
        <div className="relative max-w-[45rem]">
          <h1 id="home-title" className="text-[clamp(2.25rem,5vw,4.35rem)] font-bold leading-[1.02] tracking-[-0.05em]">
            <span className="block">Дистрибуция и</span>{" "}
            <span className="block">продвижение музыки<span className="text-[#fa5964]">.</span></span>
          </h1>
          <p className="mt-5 max-w-[29rem] text-pretty text-base leading-relaxed text-neutral-300 sm:text-lg">
            Выпускайте треки на стримингах, заказывайте продвижение и готовьте материалы для релиза.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2.5 sm:gap-3">
            <Link
              href="/cabinet?tab=register"
              prefetch={false}
              onClick={() => trackGoal("cta_register_click", { location: "hero" })}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#d72e42] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#bd2638] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:px-5"
            >
              Создать кабинет <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link
              href="#services"
              onClick={() => trackGoal("cta_features_click", { location: "hero" })}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/20 bg-[#141416] px-4 text-sm font-semibold transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:px-5"
            >
              Посмотреть услуги <ArrowDown className="size-4" aria-hidden />
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}

export function HomePlatforms() {
  return (
    <ul aria-label="Музыкальные площадки" className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-white/10 px-1 pb-5 pt-5 sm:gap-x-9">
      {platforms.map(([name, asset]) => (
        <li key={asset} className="flex items-center gap-2 text-sm font-medium text-neutral-300">
          <Image unoptimized src={`/platforms/${asset}`} alt="" width={18} height={18} className="size-[18px] object-contain" />
          {name}
        </li>
      ))}
    </ul>
  )
}
