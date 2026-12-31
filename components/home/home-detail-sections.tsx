import { proofExamples } from "@/lib/marketing/release-examples"
import Image from "next/image"
import Link from "next/link"
import { Suspense } from "react"
import {
  ArrowRight, Check, ChevronRight, FileText, Plus,
} from "lucide-react"
import { getLatestArticleLinks } from "@/lib/articles"
import { getFeaturedCaseStudies } from "@/data/cases"
import { HomeStartLink } from "./home-hero"
import styles from "./home-showcase.module.css"

const stats = [
  { value: 3000, label: "Артистов и лейблов работали с нами" },
  { value: 7000, label: "Выпущенных релизов" },
  { value: 50, label: "Музыкальных площадок" },
]

export function HomeExamples() {
  const cases = getFeaturedCaseStudies(3)
  const examples = cases.length > 0
    ? cases.map((entry) => ({ title: entry.title, detail: entry.excerpt, image: entry.coverImage, href: `/cases/${entry.slug}` }))
    : proofExamples

  return (
    <section className={`${styles.screen} ${styles.results}`} aria-labelledby="home-results">
      <div className={styles.width}>
        <h2 id="home-results" className={styles.heading} data-home-reveal="up">Музыка <span>в цифрах</span></h2>
        <p id="about" className="mt-5 max-w-2xl leading-relaxed text-[var(--home-muted)]" data-home-reveal="up">
          Parallax Music помогает артистам и лейблам готовить записи, выпускать музыку и продвигать релизы.
          {" "}<Link href="/offer" className="underline underline-offset-4">Условия работы и реквизиты</Link>
          {" · "}<Link href="#follow-us" className="underline underline-offset-4">Связаться с командой</Link>
        </p>
        <dl className={styles.stats} data-home-reveal="fade" data-home-stats>
          {stats.map(({ value, label }) => {
            const formatted = `${value.toLocaleString("ru-RU")}+`

            return (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <span className="sr-only">{formatted}</span>
                  <span data-home-count={value} aria-hidden="true">{formatted}</span>
                </dd>
              </div>
            )
          })}
        </dl>

        <div className={styles.examples}>
          <div className={styles.titleRow} data-home-reveal="up">
            <h3 className={styles.subheading}>Примеры работ</h3>
            <Link href="/cases" className={styles.textLink}>Все кейсы <ArrowRight className={styles.arrow} aria-hidden /></Link>
          </div>
          <div className={styles.examplesGrid}>
            {examples.map(({ title, detail, image, href }) => (
              <Link key={title} href={href} className={styles.exampleCard} data-home-reveal="up">
                <Image
                  src={image}
                  alt=""
                  fill
                  sizes="(max-width: 38rem) calc(100vw - 2rem), (max-width: 48rem) 36rem, (min-width: 102rem) 29.25rem, 29vw"
                />
                <div className={styles.exampleCopy}>
                  <div><h4>{title}</h4><p>{detail}</p></div>
                  <ArrowRight className={styles.arrow} aria-hidden />
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

const plans = [
  {
    title: "Подписка",
    description: "Для артистов и лейблов, которые выпускают музыку регулярно",
    features: ["Несколько релизов в рамках тарифа", "Дистрибуция на музыкальные площадки", "Статистика и отчёты по роялти в кабинете"],
    href: "/pricing",
    label: "Посмотреть подписки",
    icon: "/marketing/home-icons/subscription.webp",
  },
  {
    title: "Разовая дистрибуция Fix",
    description: "Для сингла, EP или альбома с разовой оплатой за треки",
    features: ["Выбираете количество треков", "Разовая оплата без автопродления", "Статистика и отчёты по роялти в кабинете"],
    href: "/pricing?billing=onetime",
    label: "Посмотреть тарифы Fix",
    icon: "/marketing/home-icons/fix.webp",
  },
]

export function HomePricingSummary() {
  return (
    <section className={`${styles.screen} ${styles.pricing}`} aria-labelledby="home-pricing">
      <div className={styles.width}>
        <div className={styles.centeredIntro} data-home-reveal="up">
          <h2 id="home-pricing" className={styles.heading}>Тарифы</h2>
          <p className={styles.lead}>Выберите подписку для регулярных релизов или оплатите выпуск треков один раз</p>
        </div>
        <div className={styles.plans}>
          {plans.map(({ title, description, features, href, label, icon }, index) => (
            <article key={title} className={styles.plan} data-home-reveal="up">
              <Image src={icon} width={512} height={512} alt="" unoptimized className={styles.planIcon} />
              <h3>{title}</h3>
              <p>{description}</p>
              <ul>
                {features.map((feature) => (
                  <li key={feature}><Check aria-hidden />{feature}</li>
                ))}
              </ul>
              <Link href={href} className={`${styles.button} ${index === 0 ? styles.primaryAction : styles.secondaryAction}`}>
                {label} <ArrowRight aria-hidden />
              </Link>
            </article>
          ))}
        </div>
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

async function BlogArticles() {
  const articles = await getLatestArticleLinks().catch(() => [])

  return articles.length > 0 ? (
    <ul className={styles.articleList}>
      {articles.map((article) => (
        <li key={article.slug}>
          <Link href={`/blog/${article.slug}`}>
            <span className={styles.serviceIcon}><FileText aria-hidden strokeWidth={1.6} /></span>
            <span>{article.title}</span>
            <ChevronRight className={styles.arrow} aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  ) : (
    <p className={styles.lead}>Руководства по выпуску музыки, оформлению релизов и продвижению</p>
  )
}

export function HomeClosing() {
  return (
    <section className={`${styles.screen} ${styles.closing}`} aria-labelledby="home-closing">
      <div className={styles.width}>
        <div className={styles.reading}>
          <section aria-labelledby="home-faq" data-home-reveal="up">
            <h2 id="home-faq" className={styles.subheading}>Частые вопросы</h2>
            <div className={styles.questions}>
              {questions.map(({ title, answer, href, label }) => (
                <details key={title}>
                  <summary>{title}<Plus className={styles.arrow} aria-hidden /></summary>
                  <p>{answer}</p>
                  <Link href={href} className={styles.textLink}>{label} <ArrowRight className={styles.arrow} aria-hidden /></Link>
                </details>
              ))}
            </div>
          </section>
          <section aria-labelledby="home-blog" data-home-reveal="up">
            <div className={styles.titleRow}>
              <h2 id="home-blog" className={styles.subheading}>Блог</h2>
              <Link href="/blog" className={styles.textLink}>Все статьи <ArrowRight className={styles.arrow} aria-hidden /></Link>
            </div>
            <Suspense>
              <BlogArticles />
            </Suspense>
          </section>
        </div>
        <div className={styles.closingCta} data-home-reveal="up">
          <h2 id="home-closing" className={styles.subheading}>Ваш следующий релиз начинается здесь</h2>
          <HomeStartLink location="homepage_footer">Начать работу</HomeStartLink>
        </div>
      </div>
    </section>
  )
}
