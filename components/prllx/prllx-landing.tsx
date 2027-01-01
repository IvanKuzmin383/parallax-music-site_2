"use client"

import { type ReactNode } from "react"
import { SmartlinkLivePreview } from "@/components/smartlink/smartlink-live-preview"
import { getSiteOrigin } from "@/lib/smartlink-public-origin"
import { SMARTLINK_ANIMATION_META, SMARTLINK_BUTTON_STYLES, SMARTLINK_PREVIEW_AUDIO_DURATION_SEC } from "@/lib/smartlink-theme"
import { TOOLS_SMARTLINK_ACTIVE_DAYS } from "@/lib/tools-smartlink-pricing"
import { cn } from "@/lib/utils"

const FEATURES = [
  {
    title: "30+ оформлений",
    text: "От угля и чернил до кассеты, рейва и голографии - тот же конструктор, что у релиза.",
  },
  {
    title: "Список или сетка",
    text: "Кнопки с названиями площадок или только значки. Свои ссылки и соцсети рядом.",
  },
  {
    title: `Отрывок до ${SMARTLINK_PREVIEW_AUDIO_DURATION_SEC} секунд`,
    text: "Короткое превью прямо на странице - слушатель слышит трек до клика в стриминг.",
  },
  {
    title: "Живые анимации",
    text:
      Object.values(SMARTLINK_ANIMATION_META)
        .map((m) => m.label)
        .filter((l) => l !== "Без анимации")
        .slice(0, 5)
        .join(", ") + " и другие.",
  },
] as const

function CtaLink({
  href,
  children,
  variant = "primary",
  className,
}: {
  href: string
  children: ReactNode
  variant?: "primary" | "ghost" | "outline"
  className?: string
}) {
  return (
    <a
      href={href}
      className={cn(
        "inline-flex items-center justify-center rounded-full px-6 py-3 text-sm font-semibold tracking-wide transition",
        variant === "primary" &&
          "bg-[#bd4021] text-white shadow-[0_12px_40px_rgba(226,83,47,0.35)] hover:bg-[#a53619]",
        variant === "ghost" && "text-white/80 hover:bg-white/10 hover:text-white",
        variant === "outline" &&
          "border border-white/25 bg-white/5 text-white backdrop-blur-md hover:border-white/45 hover:bg-white/10",
        className,
      )}
    >
      {children}
    </a>
  )
}

export function PrllxLanding({ price }: { price: string | null }) {
  const site = getSiteOrigin()
  const afterAuth = "/cabinet/tools/smartlinks"
  const loginHref = `${site}/cabinet?next=${encodeURIComponent(afterAuth)}`
  const registerHref = `${site}/cabinet?tab=register&next=${encodeURIComponent(afterAuth)}`

  return (
    <div className="min-h-screen bg-[#070708] text-[#F5F5F5] antialiased">
      {/* Atmosphere */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-1/4 top-0 h-[55vh] w-[70vw] rounded-full bg-[#E2532F]/18 blur-[120px]" />
        <div className="absolute -right-1/4 top-1/3 h-[45vh] w-[55vw] rounded-full bg-[#4F8CFF]/12 blur-[100px]" />
        <div className="absolute bottom-0 left-1/3 h-[40vh] w-[40vw] rounded-full bg-[#C8F542]/08 blur-[90px]" />
        <div className="sl-film-grain absolute inset-0 opacity-40" />
      </div>

      <header className="relative z-20 mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-black tracking-tighter sm:text-3xl">prllx</span>
          <span className="hidden text-xs uppercase tracking-[0.2em] text-white/65 sm:inline">.link</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <CtaLink href={loginHref} variant="ghost" className="px-4 py-2 text-xs sm:text-sm">
            Войти
          </CtaLink>
          <CtaLink href={registerHref} className="px-4 py-2 text-xs sm:text-sm">
            Создать
          </CtaLink>
        </div>
      </header>

      {/* Hero */}
      <section className="relative z-10 mx-auto grid max-w-6xl gap-10 px-4 pb-16 pt-4 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-12 lg:pb-24 lg:pt-8">
        <div className="sl-anim-rise space-y-6" style={{ ["--sl-anim-ms" as string]: "900ms" }}>
          <p className="text-xs font-medium uppercase tracking-[0.28em] text-[#ff916e]">Smartlink by Parallax</p>
          <h1 className="max-w-xl text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
            Музыка заслуживает
            <span className="block bg-gradient-to-r from-white via-white to-white/50 bg-clip-text text-transparent">
              короткий линк
            </span>
          </h1>
          <p className="max-w-md text-base leading-relaxed text-white/65 sm:text-lg">
            Соберите ссылки на все площадки на одной странице. Добавьте обложку и отрывок трека, выберите оформление.
          </p>
          <div className="flex flex-wrap gap-3">
            <CtaLink href={registerHref}>Собрать свой prllx.link</CtaLink>
            <CtaLink href={loginHref} variant="outline">
              Войти в кабинет
            </CtaLink>
          </div>
          <div className="max-w-md space-y-2 text-sm leading-relaxed text-white/75">
            <p>
              Выпускаете релиз через Parallax Music? Смартлинк для него{" "}
              <strong className="text-white">бесплатный с начала модерации</strong>. Подписка не нужна.
            </p>
            <p>
              Для остальных релизов публикация на {TOOLS_SMARTLINK_ACTIVE_DAYS} дней{" "}
              {price ? <>стоит <strong className="whitespace-nowrap text-white">{price}</strong></> : "платная"}.
            </p>
          </div>
        </div>

        <SmartlinkLivePreview />
      </section>

      <section className="relative z-10 mx-auto grid max-w-6xl gap-8 px-6 pb-14 md:grid-cols-2">
        <div>
          <h2 className="text-xl font-semibold">Промо-смартлинк до премьеры</h2>
          <p className="mt-3 text-white/75">Откройте релиз в кабинете и создайте промо-страницу. Проверьте обложку, название и дату. Один адрес можно заранее поставить в анонс и описание ролика.</p>
        </div>
        <div>
          <h2 className="text-xl font-semibold">Ссылки после выхода</h2>
          <p className="mt-3 text-white/75">Проверьте каждую кнопку с телефона. Она должна открывать нужный релиз, а не каталог артиста. Добавляйте ссылки по мере публикации на площадках.</p>
        </div>
      </section>
      {/* Features */}
      <section className="relative z-10 border-t border-white/10 bg-black/30 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-10 max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Весь конструктор - в одной ссылке</h2>
            <p className="mt-3 text-white/65">
              Те же пресеты, кнопки, шрифты и анимации, что в кабинете Parallax. Слушатель видит готовую сцену релиза.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f, i) => (
              <div
                key={f.title}
                className={cn(
                  "sl-anim-cascade rounded-2xl border border-white/10 bg-white/[0.04] p-5",
                  i % 2 === 1 && "sm:translate-y-3",
                )}
                style={{
                  ["--sl-anim-ms" as string]: "800ms",
                  ["--sl-anim-i" as string]: String(i),
                }}
              >
                <p className="text-sm font-semibold text-white">{f.title}</p>
                <p className="mt-2 text-sm leading-relaxed text-white/65">{f.text}</p>
              </div>
            ))}
          </div>
          <div className="mt-8 flex flex-wrap gap-2">
            {SMARTLINK_BUTTON_STYLES.map((style) => (
              <span
                key={style}
                className={cn(
                  "inline-flex items-center rounded-full px-3 py-1 text-[11px] uppercase tracking-wider",
                  style === "solid" && "bg-[#bd4021] text-white",
                  style === "outline" && "border border-white/30 text-white/80",
                  style === "soft" && "bg-white/15 text-white/90",
                  style === "glass" && "border border-white/20 bg-white/10 text-white backdrop-blur-md",
                  style === "bare" && "text-white/65 underline-offset-2",
                )}
              >
                {style}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* CTA band */}
      <section className="relative z-10 border-y border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 px-4 py-16 sm:px-6 lg:flex-row lg:items-center">
          <div className="max-w-xl">
            <h2 className="text-3xl font-black tracking-tight sm:text-4xl">Ваш линк - prllx.link/…</h2>
            <p className="mt-3 text-white/65">
              Создайте смартлинк в кабинете Parallax Music. Короткий домен, полный контроль над сценой и площадками.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <CtaLink href={registerHref} className="min-w-[200px]">
              Создать аккаунт
            </CtaLink>
            <CtaLink href={loginHref} variant="outline" className="min-w-[160px]">
              Войти
            </CtaLink>
          </div>
        </div>
      </section>

      <footer className="relative z-10 mx-auto flex max-w-6xl flex-col gap-3 px-4 py-10 text-sm text-white/65 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          <span className="font-semibold text-white/70">prllx.link</span>
          {" · "}
          Powered by{" "}
          <a href={site} className="underline-offset-2 hover:text-white/70 hover:underline">
            Parallax Music
          </a>
        </p>
        <div className="flex flex-wrap gap-4">
          <a href={`${site}/promotion`} className="hover:text-white/70">
            Продвижение релиза
          </a>
          <a href={`${site}/offer`} className="hover:text-white/70">
            Оферта
          </a>
          <a href={`${site}/privacy`} className="hover:text-white/70">
            Конфиденциальность
          </a>
          <a href={loginHref} className="hover:text-white/70">
            Кабинет
          </a>
        </div>
      </footer>
    </div>
  )
}
