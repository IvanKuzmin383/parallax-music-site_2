import Image from "next/image"
import Link from "next/link"
import { ArrowRight, CalendarDays, ChevronDown, Link2, Upload } from "lucide-react"
import { getPublishedArticles } from "@/lib/articles"
import { getFeaturedCaseStudies } from "@/data/cases"
import { MasteringComparePlayer } from "./mastering-compare-player"
import styles from "./home-showcase.module.css"

const linkStyle = "inline-flex w-fit items-center gap-2 text-sm font-medium hover:text-[#f86670]"
const headingStyle = "text-2xl font-semibold tracking-tight sm:text-3xl"
const proofExamples = [
  { title: "Milarada03", detail: "Видеошот и появление релиза в плейлистах", image: "/proofs/milarada03-playlists.png", href: "/features/video-shots" },
  { title: "Aduardo", detail: "Активность релиза в BandLink", image: "/proofs/aduardo-bandlink.png", href: "/distribution#analytics" },
  { title: "Nebolubvi", detail: "Релиз в редакторских плейлистах Яндекс Музыки", image: "/proofs/nebolubvi-editorial.png", href: "/distribution" },
]

export function HomeExamples() {
  const cases = getFeaturedCaseStudies(3)
  const examples = cases.length > 0
    ? cases.map((entry) => ({ title: entry.title, detail: entry.excerpt, image: entry.coverImage, href: `/cases/${entry.slug}` }))
    : proofExamples

  return (
    <section aria-labelledby="home-results">
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="home-results" className={headingStyle}>{cases.length ? "Кейсы артистов" : "Примеры релизов"}</h2>
        {cases.length > 0 && <Link href="/cases" className={linkStyle}>Все кейсы <ArrowRight className="size-4" aria-hidden /></Link>}
      </header>
      <div className="grid gap-3 md:grid-cols-3">
        {examples.map(({ title, detail, image, href }) => (
          <Link key={title} href={href} className={`${styles.card} group overflow-hidden`}>
            <div className="relative aspect-[2/1] overflow-hidden border-b border-white/10 bg-[#18181c]">
              <Image src={image} alt="" fill sizes="(min-width: 768px) 33vw, 100vw" className="object-cover object-top" />
            </div>
            <div className="flex items-start justify-between gap-4 p-4">
              <div>
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-1 text-sm leading-snug text-muted-foreground">{detail}</p>
              </div>
              <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-[#f86670]" aria-hidden />
            </div>
          </Link>
        ))}
      </div>
    </section>
  )
}

export function HomeProductDemos() {
  return (
    <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
      <section aria-labelledby="home-demos" className={`${styles.card} p-5 sm:p-6`}>
        <h2 id="home-demos" className={headingStyle}>Инструменты в действии</h2>
        <div className="mt-5 grid gap-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-medium">Мастеринг до и после</h3>
              <Link href="/features/ai-mastering" className={linkStyle}>О мастеринге <ArrowRight className="size-4" aria-hidden /></Link>
            </div>
            <MasteringComparePlayer beforeLabel="До" afterLabel="После" />
          </div>
          <Link href="/prllx" className="group flex items-center gap-3 rounded-xl border border-white/10 p-3.5 hover:border-[#fa5964]/60">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-[#f86670]">
              <Link2 className="size-5" aria-hidden />
            </span>
            <span className="flex flex-1 flex-col gap-1">
              <span className="text-sm font-semibold">Демо смартлинка</span>
              <span className="text-xs text-muted-foreground">Откройте пример и попробуйте разные оформления.</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-[#f86670]" aria-hidden />
          </Link>
        </div>
      </section>
      <section aria-labelledby="home-cabinet" className={`${styles.card} overflow-hidden p-5 sm:p-6`}>
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="home-cabinet" className={headingStyle}>Личный кабинет</h2>
          <Link href="/cabinet" className={linkStyle}>Войти <ArrowRight className="size-4" aria-hidden /></Link>
        </header>
        <p className="mt-2 text-sm text-muted-foreground">Статусы релизов, прослушивания и роялти в одном месте.</p>
        <figure className="mt-4">
          <Image
            src="/marketing/cabinet-stats.webp"
            alt="Демонстрация статистики прослушиваний в кабинете Parallax Music"
            width={1600}
            height={1000}
            sizes="(min-width: 1024px) 48vw, 100vw"
            className="aspect-[2.4/1] w-full rounded-lg border border-white/10 object-cover object-top"
          />
          <figcaption className="mt-2 text-xs text-muted-foreground">Демо-данные</figcaption>
        </figure>
      </section>
    </div>
  )
}

export function HomePricingSummary() {
  const plans = [
    { title: "Подписка", text: "Для артистов и лейблов, которые выпускают музыку регулярно.", icon: CalendarDays },
    { title: "Разовая дистрибуция Fix", text: "Оплатите нужное количество треков без подписки и автопродления.", icon: Upload },
  ]
  return (
    <section aria-labelledby="home-pricing">
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="home-pricing" className={headingStyle}>Тарифы</h2>
        <Link href="/pricing" className={linkStyle}>Сравнить тарифы <ArrowRight className="size-4" aria-hidden /></Link>
      </header>
      <div className="grid gap-3 sm:grid-cols-2">
        {plans.map(({ title, text, icon: Icon }) => (
          <Link key={title} href="/pricing" className={`${styles.card} flex items-start gap-4 p-5`}>
            <Icon className="mt-0.5 size-5 shrink-0 text-[#f86670]" aria-hidden />
            <span className="flex flex-1 flex-col gap-1">
              <span className="font-semibold">{title}</span>
              <span className="text-sm text-muted-foreground">{text}</span>
            </span>
            <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        ))}
      </div>
    </section>
  )
}

const questions = [
  { title: "Как выпустить свой первый трек?", answer: "Выберите тариф и загрузите аудио, обложку и данные о релизе. После проверки мы отправим его на выбранные площадки.", href: "/distribution", label: "Условия дистрибуции" },
  { title: "Можно ли продвигать релиз другого дистрибьютора?", answer: "Да. Выберите канал продвижения и проверьте, какие ссылки и материалы нужны для заказа.", href: "/promotion", label: "Способы продвижения" },
  { title: "Принимаете ли вы релизы, созданные с ИИ?", answer: "Да, если соблюдены требования площадок и у вас есть необходимые права. Материалы проходят модерацию.", href: "/distribution", label: "Подробнее о выпуске" },
  { title: "Где смотреть прослушивания и начисления?", answer: "Прослушивания доступны в статистике, отчёты и операции по роялти — в финансовом разделе кабинета.", href: "/distribution#analytics", label: "Аналитика и роялти" },
]

export async function HomeReading() {
  const articles = await getPublishedArticles().catch(() => [])
  return (
    <div className="grid gap-8 lg:grid-cols-[1.15fr_1fr]">
      <section aria-labelledby="home-faq">
        <h2 id="home-faq" className={`${headingStyle} mb-4`}>Частые вопросы</h2>
        <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#151517]">
          {questions.map(({ title, answer, href, label }) => (
            <details key={title} className="group px-4 sm:px-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
                {title} <ChevronDown className="size-4 shrink-0 text-muted-foreground group-open:rotate-180" aria-hidden />
              </summary>
              <p className="pb-2 text-sm leading-relaxed text-muted-foreground">{answer}</p>
              <Link href={href} className={`${linkStyle} mb-4`}>{label} <ArrowRight className="size-4" aria-hidden /></Link>
            </details>
          ))}
        </div>
      </section>
      <section aria-labelledby="home-blog">
        <header className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="home-blog" className={headingStyle}>Блог</h2>
          <Link href="/blog" className={linkStyle}>Все статьи <ArrowRight className="size-4" aria-hidden /></Link>
        </header>
        {articles.length > 0 ? (
          <ul className="divide-y divide-white/10">
            {articles.slice(0, 3).map((article) => (
              <li key={article.slug}>
                <Link href={`/blog/${article.slug}`} className="group flex items-center justify-between gap-4 py-3.5 text-sm font-medium">
                  <span>{article.title}</span>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-[#f86670]" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Руководства по выпуску музыки, оформлению релизов и продвижению.</p>}
      </section>
    </div>
  )
}
