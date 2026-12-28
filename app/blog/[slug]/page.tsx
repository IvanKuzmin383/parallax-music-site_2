import { coverDimensions, publicCover } from "../components/public-cover"
import { getArticleBySlug, getPublishedArticleIndex, getDisplayDate } from "@/lib/articles"
import { ArticleContent } from "../components/article-content"
import { ARTIST_ACCESS_SLUG, ARTIST_ACCOUNTS } from "@/lib/artist-access"
import { PLATFORM_ICON_SRC } from "@/lib/smartlink-platforms"
import { getReleaseGuide } from "@/lib/article-release-cost"
import { enrichArticle, publicArticleModified } from "@/lib/article-enrichment"
import { notFound } from "next/navigation"
import { Metadata } from "next"
import { format } from "date-fns"
import { ru } from "date-fns/locale"
import type { Article } from "@/lib/articles"
import Link from "next/link"
import { getHeroBackgroundOgUrl } from "@/lib/hero-background"
import { PARALLAX_MARK_SRC } from "@/lib/parallax-brand"
import { ToolEditor } from "@/components/public-tools/tool-editor"
import "../../tools/[slug]/tools.css"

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
    const articles = await getPublishedArticleIndex()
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
          ...await coverDimensions(cover),
          alt: article.title,
        },
      ],
      type: "article",
      publishedTime: getDisplayDate(article),
      modifiedTime: publicArticleModified(article),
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

  const tool = articleTools[slug]
  const artistGuide = slug === ARTIST_ACCESS_SLUG
  const calculator = slug === "skolko-platit-yandeks-muzyka-za-proslushivanie" || slug === "royalti-v-muzyke-kak-razdelit"
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [["Главная", siteUrl], ["Блог", siteUrl + "/blog"], [article.title, siteUrl + "/blog/" + slug]]
      .map(([name, item], index) => ({ "@type": "ListItem", position: index + 1, name, item })),
  }
  const showAdviceFirst = slug === "kak-vypustit-ai-muzyku-na-ploschadki-i-mozhno-li-eyo-monetizirovat"
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title,
    description: article.metaDescription || article.excerpt || article.title,
    image: ogImage,
    datePublished: getDisplayDate(article),
    dateModified: publicArticleModified(article),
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
    <main id="main-content" data-page-width data-page-start="nav" className="min-h-screen">
      <article className="mx-auto max-w-[860px] pb-20">
        <div className="mb-(--page-nav-gap) flex min-h-(--page-nav-height) items-center">
          <Link
            href="/blog"
            className="inline-flex min-h-(--page-nav-height) items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-primary"
          >
            <span aria-hidden="true">←</span>
            <span>Назад к списку статей</span>
          </Link>
        </div>

        <header className="mb-7 space-y-4">
          <h1 className="[overflow-wrap:anywhere]">{article.title}</h1>
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full border border-border/60 px-3 py-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {article.category}
            </span>
            <time className="text-sm text-muted-foreground">
              {format(new Date(getDisplayDate(article)), "d MMMM yyyy", { locale: ru })}
            </time>
          </div>
          {article.excerpt ? (
            <p className="text-base leading-relaxed text-muted-foreground md:text-lg">
              {article.excerpt}
            </p>
          ) : null}
          {tool && (
            <Link href={tool.href} className="inline-flex items-center gap-2 font-semibold underline underline-offset-4 hover:text-primary">
              {tool.label} <span aria-hidden>→</span>
            </Link>
          )}
        </header>

        {artistGuide && (
          <nav id="artist-guide" aria-label="Инструкции по площадкам" className="mb-7 flex scroll-mt-24 flex-wrap gap-2">
            {ARTIST_ACCOUNTS.map(({ key, name, anchor }) => (
              <a key={key} href={`#${anchor}`}
                className="group inline-flex min-h-10 items-center gap-2 rounded-full bg-foreground/5 px-3 text-sm font-medium transition-colors hover:bg-primary/10 focus-visible:outline-ring">
                <img src={PLATFORM_ICON_SRC[key]} alt="" width={18} height={18}
                  className="size-[18px] object-contain motion-safe:transition-transform motion-safe:group-hover:scale-110" />
                {name}
              </a>
            ))}
          </nav>
        )}
        {showAdviceFirst && <ArticleNextStep slug={slug} />}
        {cover && (
          <div className="mb-8 overflow-hidden rounded-2xl bg-muted/30">
            <img src={cover} alt="" className="aspect-video w-full bg-black object-contain" />
          </div>
        )}


        <div className="prose prose-lg dark:prose-invert max-w-none text-muted-foreground">
          <ArticleContent content={enrichArticle(article.slug, article.content)} guide={getReleaseGuide(article.slug)} artistGuide={artistGuide} />
        </div>

        {calculator && (
          <section aria-label="Калькулятор роялти" className="pm-tools-page" style={{ width: "100%", padding: "1.5rem 0" }}>
            <h2 className="mb-3">Рассчитайте свои роялти</h2>
            <div className="pm-workbench ym-hide-content"><ToolEditor slug="royalties" /></div>
          </section>
        )}
        {!showAdviceFirst && <ArticleNextStep slug={slug} content={article.content} />}
        {article.tags.length > 0 ? (
          <div className="mt-8 flex flex-wrap gap-2">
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
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb).replace(/</g, "\\u003c") }}
        />
      </article>
    </main>
  )
}

const checkAudio = { href: "/tools/release-check", label: "Проверить трек и обложку бесплатно" }
const checkName = { href: "/tools/artist-name-check", label: "Проверить имя артиста на площадках" }
const articleTools: Record<string, { href: string; label: string }> = {
  "kak-pridumat-psevdonim": { href: "/tools/artist-name-generator", label: "Подобрать псевдоним артиста" },
  "kak-pridumat-pripev": { href: "/tools/song-title-generator", label: "Придумать название по фразе из припева" },
  "kak-napisat-tekst-pesni": { href: "/tools/lrc-editor", label: "Синхронизировать готовый текст с песней" },
  "kak-napisat-prompt-dlya-suno": { href: "/tools/genre-finder", label: "Определить жанр референса для поля Style" },
  "udarenie-v-suno": { href: "/tools/word-stress", label: "Расставить ударения в тексте бесплатно" },
  "foto-artista-dlya-ploshchadok": { href: "/tools/artist-photo", label: "Подготовить фото для всех площадок" },
  "kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah": checkAudio,
  "kak-vypustit-ai-muzyku-na-ploschadki-i-mozhno-li-eyo-monetizirovat": checkAudio,
  "kak-vylozhit-pesnyu-v-yandeks-muzyku": checkName,
  "kak-sozdat-kartochku-artista-v-yandeks-muzyke-i-drugih-servisah": checkName,
  "kak-vybrat-distribyutora-muzyki-v-rossii": { href: "/distribution#release-cost", label: "Рассчитать стоимость выпуска" },
}

const readingPaths: Record<string, [string, string, string, string]> = {
  "kak-vypustit-ai-muzyku-na-ploschadki-i-mozhno-li-eyo-monetizirovat": [
    "Как заполнить сведения об ИИ в Parallax Music",
    "Parallax Music отправляет треки с ИИ на те же площадки, что и обычные релизы. Решение о публикации принимает каждая площадка. Если нейросеть только обработала звук, выберите «Частично - ИИ + человек» и укажите её вклад в разделе «Обработка записи». Если нейросеть создала текст, музыку и вокал, выберите «Трек полностью создан ИИ». В этом режиме заполнять этапы не нужно. Отдельно укажите, использовали ли вы ИИ для обложки.",
    "/distribution#how-to-release", "Подготовить файлы и заявку",
  ],
  "kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah": [
    "Пример исправления после модерации",
    "Если на обложке указан один исполнитель вместо дуэта, откройте замечание модератора по статусу релиза. Сверьте роли с участниками. Откройте релиз или нажмите на значок ключа в списке. Обновите обложку или исправьте данные заявки, проверьте дату выхода и отправьте релиз повторно.",
    "/distribution#release-timing", "Проверить срок до премьеры",
  ],
  "kak-smenit-distribyutora-i-sohranit-proslushivaniya-i-isrc": [
    "Какие идентификаторы собрать",
    "ISRC относится к записи, UPC к релизу. Для альбома составьте список ISRC по порядку треков. Если меняли аудио, уточните у дистрибьютора, можно ли использовать прежний код для этой версии. Совпадение кодов само по себе не гарантирует перенос статистики.",
    "/blog/kak-perenesti-reliz-k-drugomu-distribyutoru-i-sohranit-statistiku", "Что проверить, если после переноса появились два счётчика",
  ],
  "kak-perenesti-reliz-k-drugomu-distribyutoru-i-sohranit-statistiku": [
    "Как проверить результат переноса",
    "Сохраните ссылки на страницы релиза до переноса. Сравните их с новой поставкой по трекам, длительности и карточкам артистов. До снятия прежней версии согласуйте порядок действий с обеими командами.",
    "/blog/kak-smenit-distribyutora-i-sohranit-proslushivaniya-i-isrc", "Как спланировать перенос каталога к другому дистрибьютору",
  ],
  "kak_popast_v_plejlisty": [
    "Шаблон письма куратору плейлиста",
    "Здравствуйте! Я [имя] из проекта [название]. Предлагаю для подборки «[плейлист]» сингл «[трек]». Он подойдёт к соседним песням по [темпу, настроению или звучанию]. Послушайте с [минута и секунда], там [что меняется в песне]. Премьера [дата]. Ссылка на прослушивание [адрес]. Со мной можно связаться по [контакт].",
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
    "/tools/artist-photo", "Подготовить фото для карточек артиста",
  ],
  "kak-vybrat-distribyutora-muzyki-v-rossii": [
    "Сравните затраты на свой график выхода",
    "Посчитайте число треков, месяцы загрузок и расходы за перерывы между премьерами. Уточните условия обслуживания каталога после окончания подписки.",
    "/pricing", "Сравнить подписку и разовый выпуск",
  ],
}

function ArticleNextStep({ slug, content = "" }: { slug: string; content?: string }) {
  const item = readingPaths[slug]
  if (!item) return null
  const [title, body, href, label] = item
  // The revised CMS articles already include their next step in the text.
  if (content.includes(`](${href})`)) return null
  return (
    <aside className="my-8 border-t border-white/15 pt-6">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      <p className="my-4 leading-relaxed text-muted-foreground">{body}</p>
      <Link href={href} className="font-semibold underline underline-offset-4">{label}</Link>
    </aside>
  )
}
