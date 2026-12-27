import { HERO_BACKGROUND } from "@/lib/hero-background"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ToolIntro } from "@/components/public-tools/tool-intro"
import { ArrowUpRight } from "lucide-react"
import { ErrorBoundary } from "@/components/error-boundary"
import { freeTools, type FreeToolSlug } from "@/lib/marketing/public-tools"
import { ToolEditor } from "@/components/public-tools/tool-editor"
import { enabledCatalogs } from "@/lib/public-tools/artist-catalogs"
import "./tools.css"

const base = (process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru").replace(/\/$/, "")
const pages: Record<FreeToolSlug, {
  title: string
  description: string
  question: string
  answer: string
  links: [string, string][]
}> = {
  "track-analysis": {
    title: "Анализ трека онлайн",
    description: "Узнайте тональность и BPM, проверьте громкость и стерео. Сравните трек с референсом и выберите фрагмент для сниппета. Аудио остаётся в браузере.",
    question: "Как понять, что в треке стоит исправить?",
    answer: "Нажмите на отметку времени и послушайте фрагмент в оригинале и в моно. Для сравнения выберите трек похожего жанра. Плеер выровняет громкость двух записей. Различия в спектре могут быть частью замысла. Тональность, темп и границы повторов определяются приблизительно.",
    links: [["/features/online-mastering", "Онлайн-мастеринг"], ["/tools/release-check", "Проверить трек и обложку"], ["/tools/trim-audio", "Обрезать песню"], ["/features/snippets", "Сделать сниппет"]],
  },
  "artist-photo": {
    title: "Фото артиста под все площадки",
    description: "Загрузите один портрет и подготовьте фото для Яндекс Музыки, VK Музыки, Spotify, Apple Music, Звука и YouTube. Скачайте отдельные кадры или весь комплект в ZIP.",
    question: "Как выбрать фото для карточки артиста?",
    answer: "Возьмите чёткий снимок без надписей, с запасом места сверху и по бокам. Для Apple Music лучше выбрать кадр от 2400 × 2400 пикселей. Проверьте, как лицо выглядит в круге и на узкой шапке. Направляющие в файл не попадут. Размеры служат ориентирами, перед отправкой сверьте правила площадки.",
    links: [["/tools/artist-name-check", "Проверить псевдоним"], ["/tools/release-check", "Проверить релиз"], ["/distribution", "Выпустить трек"]],
  },
  "artist-name-check": {
    title: "Проверить имя артиста на\u00a0музыкальных площадках",
    description: "Узнайте, кто уже выпускает музыку под похожим псевдонимом. Можно сравнить два написания, например на кириллице и латинице.",
    question: "Что делать, если у другого артиста такое же имя?",
    answer: "Откройте карточку, сравните релизы и сохраните ссылку на свой профиль, если он уже есть. Перед выпуском сообщите дистрибьютору, какие карточки принадлежат вам. Если это дебют, обсудите создание отдельной карточки. Поиск видит только опубликованные профили и не подтверждает права на псевдоним.",
    links: [["/tools/artist-photo", "Подготовить фото артиста"], ["/tools/release-check", "Проверить трек и обложку"], ["/distribution", "Выпустить музыку"], ["/pricing", "Стоимость выпуска"]],
  },
  "release-check": {
    title: "Проверить трек и обложку перед релизом",
    description: "Проверьте звук, размер обложки и данные сингла по требованиям Parallax Music. Исправьте файлы и скачайте их или продолжите выпуск в кабинете.",
    question: "Как подготовить релиз к модерации?",
    answer: "Лучше начать с исходного стереомастера. Подготовьте WAV PCM 44,1 кГц, 16 или 24 бита и квадратную обложку 3000 × 3000 пикселей. Сверьте написание имени и названия на обложке и в заявке. Техническая проверка не подтверждает права на материалы и не гарантирует приём релиза.",
    links: [["/tools/track-analysis", "Разобрать звучание трека"], ["/distribution", "Как выпустить трек"], ["/features/online-mastering", "Мастеринг"], ["/features/ai-covers", "Создать обложку"]],
  },
  "trim-audio": {
    title: "Обрезать песню онлайн",
    description: "Выберите фрагмент на волне или задайте время вручную. Послушайте результат, настройте плавное начало и конец и скачайте отрывок.",
    question: "Как вырезать припев для сниппета?",
    answer: "Отметьте начало первой фразы и конец последней. Оставьте короткий запас перед вокалом и послушайте стык. Для редактора сниппетов Parallax Music выберите от 5 до 30 секунд.",
    links: [["/tools/bpm", "Узнать BPM"], ["/features/snippets", "Редактор сниппетов"], ["/tools/ai-music-video", "Собрать клип"]],
  },
  "change-key": {
    title: "Изменить тональность песни онлайн",
    description: "Поднимите или опустите тональность песни либо минусовки на несколько полутонов. Сравните с оригиналом и сохраните свою версию.",
    question: "Как подобрать тональность для своего голоса?",
    answer: "Начните с самого высокого фрагмента припева. Если верхние ноты неудобны, попробуйте опустить минусовку на один или два полутона. При больших сдвигах особенно внимательно послушайте согласные и ударные.",
    links: [["/tools/trim-audio", "Вырезать фрагмент"], ["/tools/slowed-reverb", "Изменить скорость"], ["/tools/release-check", "Проверить файл"]],
  },
  bpm: {
    title: "Определить BPM трека онлайн",
    description: "Узнайте темп по записи или настучите его вручную. Используйте результат для обрезки по тактам и настройки эффектов.",
    question: "Почему трек можно услышать и в 90, и в 180 BPM?",
    answer: "Ритм можно считать по сильным долям или по более частым ударам. Сравните обе версии с пульсом баса и малого барабана. Уверенность показывает регулярность ударов на фрагменте. При смене темпа измерьте куплет и припев отдельно.",
    links: [["/tools/track-analysis", "Узнать тональность и громкость"], ["/tools/delay-reverb", "Дилей и реверб"], ["/tools/trim-audio", "Обрезать песню"]],
  },
  "delay-reverb": {
    title: "Калькулятор дилея и реверба по BPM",
    description: "Рассчитайте время задержки в миллисекундах, частоту LFO, pre-delay и decay для темпа вашего трека.",
    question: "Как рассчитать дилей на восьмую с точкой?",
    answer: "Разделите 60 000 на BPM, чтобы получить четверть в миллисекундах. Для восьмой поделите результат пополам, для точки прибавьте ещё половину восьмой. При 120 BPM получится 375 мс. Это время можно сразу вставить в плагин.",
    links: [["/tools/bpm", "Измерить темп"], ["/tools/slowed-reverb", "Добавить реверб"], ["/features/online-mastering", "Мастеринг"]],
  },
  "word-stress": {
    title: "Расставить ударения в тексте онлайн",
    description: "Поставьте ударения в русском тексте по словарю и уточните произношение вручную. Скопируйте слова для Suno вместе с куплетами, припевами и тегами.",
    question: "Как обозначить ударение в Suno?",
    answer: "Попробуйте знак над гласной, например «замо́к». Если слово звучит неверно, сравните вариант с заглавной гласной «замОк» или поменяйте соседние слова. Варианты произношения зависят от контекста. В словах с «ё» дополнительный знак обычно не нужен. Результат генерации лучше проверить на слух.",
    links: [["/blog/udarenie-v-suno", "Как исправить произношение"], ["/tools/suno-prompts", "Собрать промпт для Suno"], ["/stihi", "Сделать песню из стихов"]],
  },
  "suno-prompts": {
    title: "Конструктор промптов для Suno",
    description: "Расставьте куплеты и припевы. Инструкции для Suno соберутся на английском, слова песни останутся на языке оригинала.",
    question: "Что написать в промпте для песни?",
    answer: "Опишите звучание и развитие трека. Например, камерный инди-поп, 92 BPM, близкий женский вокал, акустическая гитара в куплетах и многоголосие в припеве. Конструктор собирает текст и не подключается к вашему аккаунту Suno.",
    links: [["/tools/word-stress", "Расставить ударения"], ["/features/music-generation", "Генерация музыки"], ["/features/online-mastering", "Онлайн-мастеринг"], ["/stihi", "Песня на свои стихи"]],
  },
  "ai-music-video": {
    title: "Создать клип по песне с нейросетью",
    description: "Соберите абстрактный музыкальный клип. Нейросеть анализирует звучание записи и подбирает смены сцен, а вы выбираете фрагмент, палитру и формат.",
    question: "Какой видеоряд получится?",
    answer: "Нейросеть Кохонена группирует похожие по звучанию части трека прямо на устройстве. Графика движется в такт музыке. Здесь нет генерации актёров или сюжетных кадров по тексту. Экспорт идёт в реальном времени, оставьте вкладку открытой до завершения.",
    links: [["/features/vertical-videos", "Заказать монтаж"], ["/features/music-video", "Выпустить клип"], ["/features/snippets", "Сделать сниппет"]],
  },
  royalties: {
    title: "Калькулятор роялти с площадок",
    description: "Рассчитайте доход за прослушивание и доли соавторов по своему отчёту или оцените будущие начисления по собственной ставке.",
    question: "Сколько платит Яндекс Музыка за одно прослушивание?",
    answer: "Проверьте ваш отчёт за конкретный период. Разделите начисления на число учтённых прослушиваний из того же отчёта. Средняя ставка относится к этой выборке. Она может отличаться для других площадок, периодов и условий договора.",
    links: [["/pricing", "Стоимость выпуска"], ["/distribution", "Условия дистрибуции"]],
  },
}

type Props = { params: Promise<{ slug: string }> }
export const dynamicParams = false

export function generateStaticParams() {
  return freeTools.map(({ slug }) => ({ slug }))
}

function getPage(path: string) {
  const item = freeTools.find((tool) => tool.slug === path)
  if (!item) notFound()
  return { slug: item.slug, ...pages[item.slug], url: base + "/tools/" + item.slug }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = getPage((await params).slug)
  const title = page.title + " бесплатно | Parallax Music"
  return {
    title: { absolute: title },
    description: page.description,
    alternates: { canonical: page.url },
    openGraph: { images: [HERO_BACKGROUND.jpg], type: "website", title, url: page.url, description: page.description },
  }
}

export default async function ToolPage({ params }: Props) {
  const page = getPage((await params).slug)
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication", applicationCategory: "MultimediaApplication", operatingSystem: "Any",
        name: page.title, url: page.url, description: page.description, inLanguage: "ru",
        offers: { "@type": "Offer", price: "0", priceCurrency: "RUB" },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [["Главная", base], ["Инструменты", base + "/features"], [page.title, page.url]]
          .map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })),
      },
    ],
  }

  return <main className="min-h-screen" id="main-content">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />
    <div data-page-width data-page-start="nav" className="pm-tools-page">
      <ToolIntro title={page.title} description={page.description} />
      <div className="pm-workbench ym-hide-content">
        <ErrorBoundary>
          <ToolEditor slug={page.slug} automatic={page.slug === "artist-name-check" ? enabledCatalogs() : undefined} />
        </ErrorBoundary>
      </div>
      <aside className="pm-more">
        <div><h2>{page.question}</h2><p>{page.answer}</p></div>
        <nav aria-label="Следующий шаг">
          <h2>Следующий шаг</h2>
          {page.links.map(([url, name]) => <Link key={url} href={url}>{name}<ArrowUpRight size={18} /></Link>)}
        </nav>
      </aside>
    </div>
  </main>
}
