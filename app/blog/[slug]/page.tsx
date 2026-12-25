import { publicCover } from "../components/public-cover"
import { getArticleBySlug, getPublishedArticles, getDisplayDate } from "@/lib/articles"
import { ArticleContent } from "../components/article-content"
import { notFound } from "next/navigation"
import { Metadata } from "next"
import { format } from "date-fns"
import { ru } from "date-fns/locale"
import type { Article } from "@/lib/articles"
import Link from "next/link"
import { getHeroBackgroundOgUrl } from "@/lib/hero-background"
import { PARALLAX_MARK_SRC } from "@/lib/parallax-brand"

// Отключаем статическую генерацию, чтобы новые статьи обрабатывались динамически
export const dynamic = 'force-dynamic'
export const revalidate = 0

interface BlogPostPageProps {
  params: Promise<{ slug: string }>
}

async function getArticle(slug: string): Promise<Article | null> {
  return await getArticleBySlug(slug)
}

function resolveOgImageUrl(ogImage: string | undefined, siteUrl: string, fallback: string): string {
  if (!ogImage) return fallback
  if (ogImage.startsWith("http://") || ogImage.startsWith("https://")) return ogImage
  return `${siteUrl}${ogImage.startsWith("/") ? ogImage : `/${ogImage}`}`
}

// Опционально: генерируем статические параметры для существующих статей (для оптимизации)
// Но с dynamic = 'force-dynamic' это не обязательно
export async function generateStaticParams() {
  try {
    const articles = await getPublishedArticles()
    return articles.map((article) => ({
      slug: article.slug,
    }))
  } catch (error) {
    // Если не удалось загрузить статьи, возвращаем пустой массив
    // Страница все равно будет работать динамически
    console.error('Error generating static params:', error)
    return []
  }
}

export async function generateMetadata({ params }: BlogPostPageProps): Promise<Metadata> {
  const { slug } = await params
  const article = await getArticle(slug)

  if (!article || !article.published) {
    return {
      title: "Статья не найдена",
    }
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"
  const defaultOg = getHeroBackgroundOgUrl(siteUrl)
  // Для соцсетей предпочтительна 16:9 обложка страницы
  const cover = await publicCover(slug, article.heroImage, article.ogImage)
  const ogImage = resolveOgImageUrl(cover, siteUrl, defaultOg)
  const articlePath = `/blog/${article.slug}`

  return {
    title: article.title,
    alternates: { canonical: articlePath },
    description: article.metaDescription || article.excerpt || article.title,
    keywords: article.keywords,
    openGraph: {
      url: articlePath,
      title: article.title,
      description: article.metaDescription || article.excerpt || article.title,
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: article.title,
        },
      ],
      type: "article",
      publishedTime: getDisplayDate(article),
      modifiedTime: article.updatedAt,
      authors: ["Parallax Music"],
      tags: article.tags,
    },
    twitter: {
      card: "summary_large_image",
      title: article.title,
      description: article.metaDescription || article.excerpt || article.title,
      images: [ogImage],
    },
  }
}

export default async function BlogPostPage({ params }: BlogPostPageProps) {
  const { slug } = await params
  const article = await getArticle(slug)

  if (!article || !article.published) {
    notFound()
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"
  const defaultOg = getHeroBackgroundOgUrl(siteUrl)
  // Для соцсетей предпочтительна 16:9 обложка страницы
  const cover = await publicCover(slug, article.heroImage, article.ogImage)
  const ogImage = resolveOgImageUrl(cover, siteUrl, defaultOg)

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title,
    description: article.metaDescription || article.excerpt || article.title,
    image: ogImage,
    datePublished: getDisplayDate(article),
    dateModified: article.updatedAt,
    author: {
      "@type": "Organization",
      name: "Parallax Music",
    },
    publisher: {
      "@type": "Organization",
      name: "Parallax Music",
      logo: {
        "@type": "ImageObject",
        url: `${siteUrl}${PARALLAX_MARK_SRC}`,
      },
    },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": `${siteUrl}/blog/${article.slug}`,
    },
    keywords: article.keywords.join(", "),
    articleSection: article.category,
  }

  return (
    <main id="main-content" className="min-h-screen">
      <article className="mx-auto w-full max-w-[860px] px-4 pb-20 pt-28 sm:px-6 md:pt-32 lg:px-8">
        <div className="mb-8 space-y-2">
          <Link
            href="/blog"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-primary"
          >
            <span aria-hidden="true">←</span>
            <span>Назад к списку статей</span>
          </Link>

          <nav className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
            <Link href="/blog" className="transition-colors hover:text-primary">
              Блог
            </Link>
            <span className="text-muted-foreground/70">/</span>
            <span className="line-clamp-1 text-foreground">{article.title}</span>
          </nav>
        </div>

        {cover && (
          <div className="relative mb-8 aspect-video max-h-[420px] w-full overflow-hidden rounded-2xl border border-border/40 bg-muted/30">
            <img
              src={cover}
              alt=""
              className="h-full w-full object-cover"
              sizes="(max-width: 1024px) 100vw, 860px"
            />
          </div>
        )}

        <header className="mb-8 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full border border-border/60 px-3 py-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {article.category}
            </span>
            <time className="text-sm text-muted-foreground">
              {format(new Date(getDisplayDate(article)), "d MMMM yyyy", { locale: ru })}
            </time>
          </div>
          <h1 className="text-[2rem] font-bold leading-[1.1] tracking-tight sm:text-4xl md:text-5xl">
            {article.title}
          </h1>
          {article.excerpt ? (
            <p className="text-lg leading-relaxed text-muted-foreground md:text-xl">
              {article.excerpt}
            </p>
          ) : null}
          {article.tags.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {article.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-md bg-white/5 px-3 py-1 text-sm text-muted-foreground"
                >
                  #{tag}
                </span>
              ))}
            </div>
          ) : null}
        </header>

        <div className="prose prose-lg dark:prose-invert max-w-none text-muted-foreground">
          <ArticleContent content={article.content} />
        </div>

        <ArticleNextStep slug={slug} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </article>
    </main>
  )
}

const readingPaths: Record<string, [string, string, string, string]> = {
  "kak-vypustit-ai-muzyku-na-ploschadki-i-mozhno-li-eyo-monetizirovat": [
    "Как заполнить сведения об ИИ в Parallax Music",
    "Если нейросеть только обработала звук, разделите работу над фонограммой и авторство музыки и текста. Если сгенерирована вся песня, укажите участие ИИ на каждом соответствующем этапе. Сохраните условия тарифа сервиса на дату создания и подтверждение права на коммерческий выпуск. В обоих случаях Parallax отправляет запись на те же площадки, что и обычный трек. Решение о публикации принимает каждая площадка.",
    "/distribution#how-to-release", "Подготовить файлы и заявку",
  ],
  "kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah": [
    "Пример исправления после модерации",
    "В заявке указано имя дуэта, а на обложке остался только один исполнитель. Сверьте роли с участниками, обновите макет или данные заявки по замечанию модератора. В разделе «Дистрибуция» нажмите «Исправить», проверьте дату выхода и отправьте релиз повторно.",
    "/distribution#release-timing", "Проверить срок до премьеры",
  ],
  "kak-smenit-distribyutora-i-sohranit-proslushivaniya-i-isrc": [
    "Какие идентификаторы собрать",
    "ISRC относится к записи, UPC к релизу. Для альбома составьте список ISRC по порядку треков. Если меняли аудио, уточните у дистрибьютора, можно ли использовать прежний код для этой версии. Совпадение кодов само по себе не гарантирует перенос статистики.",
    "/blog/kak-perenesti-reliz-k-drugomu-distribyutoru-i-sohranit-statistiku", "Порядок переноса каталога",
  ],
  "kak-perenesti-reliz-k-drugomu-distribyutoru-i-sohranit-statistiku": [
    "Как проверить результат переноса",
    "Сохраните ссылки на страницы релиза до переноса. Сравните их с новой поставкой по трекам, длительности и карточкам артистов. До снятия прежней версии согласуйте порядок действий с обеими командами.",
    "/blog/kak-smenit-distribyutora-i-sohranit-proslushivaniya-i-isrc", "Как сверить ISRC и UPC",
  ],
  "kak_popast_v_plejlisty": [
    "Что написать куратору",
    "Укажите стиль, конкретную подборку и момент, с которого стоит слушать трек. Например, «Для вашей вечерней акустической подборки предлагаю балладу с двумя гитарами. На 0:32 вступает второй голос». Добавьте одну рабочую ссылку.",
    "/blog/kak-popast-v-pleylisty-yandex-muzyki", "Виды подборок в Яндекс Музыке",
  ],
  "kak-popast-v-pleylisty-yandex-muzyki": [
    "Как выбрать способ подачи",
    "Для редакции подготовьте историю релиза и дату премьеры. Для пользовательской подборки проверьте соответствие аудитории и условия куратора. Платное размещение у куратора не даёт места в редакционном плейлисте.",
    "/promotion/yandex-playlists", "Посмотреть условия размещения",
  ],
  "kak-sozdat-kartochku-artista-v-yandeks-muzyke-i-drugih-servisah": [
    "Проверка перед первой публикацией",
    "Найдите свой псевдоним в каталоге. Если обнаружили тёзку, не привязывайте заявку к чужой странице. Для уже вышедших треков сохраните ссылки на правильные профили по каждой площадке.",
    "/blog/kak-vylozhit-pesnyu-v-yandeks-muzyku", "Выпуск песни в Яндекс Музыке",
  ],
  "kak-vybrat-distribyutora-muzyki-v-rossii": [
    "Сравните затраты на свой график выхода",
    "Посчитайте число треков, месяцы загрузок и расходы за перерывы между премьерами. Уточните условия обслуживания каталога после окончания подписки.",
    "/pricing", "Сравнить подписку и разовый выпуск",
  ],
}

function ArticleNextStep({ slug }: { slug: string }) {
  const item = readingPaths[slug]
  if (!item) return null
  const [title, body, href, label] = item
  return (
    <aside className="mt-10 border-t border-white/15 pt-7">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      <p className="my-4 leading-relaxed text-muted-foreground">{body}</p>
      <Link href={href} className="font-semibold underline underline-offset-4">{label}</Link>
    </aside>
  )
}
