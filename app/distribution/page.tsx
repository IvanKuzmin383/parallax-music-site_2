import { HERO_BACKGROUND } from "@/lib/hero-background"
import { MAX_RELEASE_WAV_MIB } from "@/lib/cabinet-wav-upload-limits"
import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { ArrowRight, AudioLines, Check, UserRoundSearch } from "lucide-react"
import home from "@/components/home/home-showcase.module.css"
import { Button } from "@/components/ui/button"
import { calculateFixPackTotalRub } from "@/lib/fix-pack-pricing"
import { PLAN_PRICES } from "@/lib/plan-pricing"
import { getTrackLimit } from "@/lib/subscription-plans"
import { PLATFORM_ICON_SRC } from "@/lib/smartlink-platforms"
import { DISTRIBUTION_POINTS } from "@/lib/marketing/distribution-points"
import {
  RELEASE_DATE_ACCELERATED_WORKING_DAYS,
  RELEASE_DATE_FAST_WORKING_DAYS,
  RELEASE_DATE_STANDARD_FROM_CALENDAR_DAYS,
  RELEASE_DATE_TIER_PRICE_RUB,
} from "@/lib/release-date-tiers"
import { ReleaseCost } from "./release-cost"

const fix = calculateFixPackTotalRub(1)
const start = PLAN_PRICES.start.priceMonth
const standardDays = RELEASE_DATE_STANDARD_FROM_CALENDAR_DAYS
const accelerated = RELEASE_DATE_ACCELERATED_WORKING_DAYS
const uploadHref = "/cabinet?tab=register&next=%2Fcabinet%2Fupload"
const title = "Дистрибуция музыки на 50+ площадок"
const description = `Выпустите музыку в Яндекс Музыке, VK Музыке, Spotify и Apple Music. Fix - ${fix} ₽ за один трек, Start - ${start} ₽ в месяц. Расчёт по числу треков и дате выхода.`

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/distribution" },
  openGraph: { images: [HERO_BACKGROUND.jpg], title: `${title} | Parallax Music`, description, url: "/distribution" },
}

const platforms = [
  ["yandex", "Яндекс Музыка"],
  ["vk", "VK Музыка"],
  ["sberzvuk", "Звук"],
  ["spotify", "Spotify"],
  ["appleMusic", "Apple Music"],
  ["youtubeMusic", "YouTube Music"],
] as const

const linkClass = "font-medium text-foreground underline decoration-muted-foreground/60 underline-offset-4 hover:decoration-primary"
const containerClass = `container mx-auto px-4 ${home.headerWidth}`
const heroLinkClass = "inline-flex min-h-10 items-center gap-2 text-sm font-medium transition-colors hover:text-[var(--home-accent)]"
const sectionClass = "scroll-mt-24 border-t border-border/40 py-12 md:py-16"
const headingClass = "text-balance text-2xl font-semibold tracking-tight md:text-3xl"

function UploadLink() {
  return (
    <Button size="lg" className={home.primaryAction} asChild>
      <Link href={uploadHref} prefetch={false}>Загрузить релиз <ArrowRight aria-hidden /></Link>
    </Button>
  )
}

export default function DistributionPage() {
  return (
    <main id="main-content" className="min-h-screen">
      <section className="relative isolate overflow-hidden pb-12 pt-24 md:pb-16 md:pt-36">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_10%_35%,var(--primary),transparent_65%)] opacity-10" />
        <div className={`${containerClass} grid items-center gap-7 lg:grid-cols-[1.25fr_1fr] lg:gap-12 xl:gap-16`}>
          <div className="min-w-0 space-y-4 sm:space-y-6">
            <h1 className="text-balance text-4xl font-bold leading-[1.07] tracking-tight sm:text-5xl xl:text-[min(4.15vw,3.75rem)]">
              Дистрибуция музыки <span className="block text-primary">на 50+ площадок</span>
            </h1>
            <p className="max-w-xl text-pretty leading-relaxed text-muted-foreground sm:text-lg">
              Отправьте сингл, EP или альбом одной заявкой. Мы проверим релиз и доставим его
              в Яндекс Музыку, VK Музыку и другие сервисы.
            </p>
            <ul className="space-y-2 text-base">
              {[
                `Fix - ${fix} ₽ за один трек без подписки`,
                `Start - ${start} ₽ в месяц за каталог до ${getTrackLimit("Start")} треков`,
                "0% комиссии Parallax Music с роялти",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check aria-hidden className="mt-1 size-4 shrink-0 text-primary" /> {item}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-5">
              <UploadLink />
              <Link className={heroLinkClass} href="#release-timing">
                Сроки и доплаты <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
            <div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Перед загрузкой подтвердите профиль и выберите тариф
              </p>
              <div className="mt-2 flex flex-wrap gap-x-6">
                <Link href="/tools/release-check" className={heroLinkClass}>
                  <AudioLines aria-hidden className="size-4 shrink-0 text-primary" />
                  Проверить трек и обложку бесплатно
                </Link>
                <Link href="/tools/artist-name-check" className={heroLinkClass}>
                  <UserRoundSearch aria-hidden className="size-4 shrink-0 text-primary" />
                  Проверить имя артиста
                </Link>
              </div>
            </div>
          </div>
          <ReleaseCost />
        </div>
      </section>

      <section id="platforms" className={sectionClass}>
        <div className={containerClass}>
          <h2 className={headingClass}>Где слушатели найдут ваш трек</h2>
          <ul className="my-7 grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-3 xl:grid-cols-6">
            {platforms.map(([key, name]) => (
              <li key={key} className="flex items-center gap-2.5 text-sm font-medium sm:text-base">
                <Image src={PLATFORM_ICON_SRC[key]} alt="" width={28} height={28} unoptimized className="size-7 shrink-0 object-contain" />
                {name}
              </li>
            ))}
          </ul>
          <p className="max-w-3xl text-muted-foreground">
            Если вы уже выпускали музыку, заранее скопируйте ссылки на свои карточки артиста.
            При оформлении заявки проверьте, что в карточках указаны именно ваши треки.
            Если выпускаете музыку впервые, не указывайте профиль другого артиста с таким же именем.
          </p>
          <div className="mt-7 grid gap-6 sm:grid-cols-2">
            {[
              ["Яндекс Музыка", "Чтобы песню могли слушать другие, отправьте релиз в каталог через дистрибьютора. Личная загрузка файла этого не делает.", "/blog/kak-vylozhit-pesnyu-v-yandeks-muzyku", "Как выложить песню в Яндекс Музыку"],
              ["VK Музыка", "Для выпуска в каталоге укажите исполнителя и ссылку на его музыкальную карточку, если она уже есть. После выхода откройте имя артиста под треком и проверьте, что там ваши релизы.", "/blog/kak-sozdat-kartochku-artista-v-yandeks-muzyke-i-drugih-servisah", "Как проверить карточку артиста"],
              ["Apple Music", "Сначала отправьте релиз на площадку. Когда запись доступна не менее пяти рабочих дней, найдите свою страницу в Apple Music for Artists и запросите доступ к профилю.", "https://artists.apple.com/support/1101-claim-your-account", "Инструкция Apple для артистов"],
              ["YouTube Music", "У видеоклипа на вашем канале и аудиозаписи в каталоге разные пути публикации. Для музыкального релиза отправьте мастер, обложку и данные трека. Для клипа подготовьте отдельный видеофайл.", "/features/music-video", "Как выпустить видеоклип"],
            ].map(([name, text, href, label]) => (
              <div key={name}>
                <h3 className="text-xl font-semibold">{name}</h3>
                <p className="my-3 text-muted-foreground">{text}</p>
                <Link className={linkClass} href={href}>{label}</Link>
              </div>
            ))}
          </div>
          <p className="mt-7 max-w-3xl leading-relaxed">
            Статус «Отправлен на площадки» подтверждает отправку. В день выхода проверьте ссылки в карточке релиза.
            Если песня попала к тёзке, пришлите в поддержку UPC релиза, ссылку на ошибочную страницу и на свой профиль.
          </p>
          <details className="mt-4 max-w-3xl">
            <summary className="cursor-pointer py-2 font-semibold">Что делать, если трек не появился в день выхода?</summary>
            <p className="leading-relaxed text-muted-foreground">
              Проверьте согласованную дату и статус в кабинете. Если релиз отправлен, поищите его по имени артиста
              и названию на каждой площадке. Если песни нет только в одном сервисе, укажите в обращении название сервиса,
              дату выхода, UPC релиза и ISRC трека. Приложите ссылку на релиз там, где он уже доступен.
            </p>
          </details>
        </div>
      </section>

      <section id="pricing" className={sectionClass}>
        <div className={containerClass}>
          <h2 className={headingClass}>Что выбрать для выпуска музыки: Fix или подписку?</h2>
          <div className="mt-7 grid gap-6 md:grid-cols-2">
            <div className="space-y-3">
              <h3 className="text-xl font-semibold">Fix · оплата за треки</h3>
              <p className="max-w-xl leading-relaxed text-muted-foreground">
                Вы платите один раз за выбранное количество треков. Например, три трека в одном заказе стоят
                {" "}{calculateFixPackTotalRub(3).toLocaleString("ru-RU")} ₽, а шесть - {calculateFixPackTotalRub(6).toLocaleString("ru-RU")} ₽.
                Ежемесячных списаний по Fix нет.
              </p>
              <Link className={linkClass} href="/pricing?billing=onetime#pricing">Посмотреть цены Fix</Link>
            </div>
            <div className="space-y-3">
              <h3 className="text-xl font-semibold">Start · подписка на месяц</h3>
              <p className="max-w-xl leading-relaxed text-muted-foreground">
                Для первого сингла месяц Start стоит {start} ₽. Если продлить подписку ещё на месяц,
                два месяца обойдутся в {start * 2} ₽. Лимит в {getTrackLimit("Start")} трека действует на весь каталог
                и не обнуляется при продлении. Автопродление можно отключить при оплате.
              </p>
              <Link className={linkClass} href="/pricing?billing=subscription#pricing">Сравнить подписки</Link>
            </div>
          </div>
        </div>
      </section>

      <section id="release-timing" className={sectionClass}>
        <div className={`${containerClass} grid gap-8 lg:grid-cols-2 lg:gap-16`}>
          <div className="space-y-4">
            <h2 className={headingClass}>Как быстро можно выпустить трек на площадках?</h2>
            <p className="leading-relaxed text-muted-foreground">
              Ближайшая плановая дата выхода - через {accelerated.from} рабочих дня. Например, если отправить
              трек в понедельник, можно выбрать четверг. Сингл на Fix с ускоренной загрузкой обойдётся в
              {" "}{(fix + RELEASE_DATE_TIER_PRICE_RUB.accelerated).toLocaleString("ru-RU")} ₽ без дополнительных услуг.
            </p>
            <p className="leading-relaxed text-muted-foreground">
              Выход можно назначить на будний день. Для питчинга оставьте минимум {standardDays} календарных дней.
              При более коротком сроке площадки могут опубликовать трек позже выбранной даты.
            </p>
          </div>
          <div>
            <h3 className="text-lg font-semibold">Доплата за срок на один релиз</h3>
            <dl className="mt-3 divide-y divide-border/60">
              {[
                { label: `От ${standardDays} календарных дней`, fee: RELEASE_DATE_TIER_PRICE_RUB.standard },
                { label: `От ${RELEASE_DATE_FAST_WORKING_DAYS.from} рабочих дней, если осталось меньше ${standardDays} календарных`, fee: RELEASE_DATE_TIER_PRICE_RUB.fast },
                { label: `${accelerated.from}–${accelerated.to} рабочих дней`, fee: RELEASE_DATE_TIER_PRICE_RUB.accelerated },
              ].map(({ label, fee }) => (
                <div key={label} className="flex justify-between gap-5 py-4">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="shrink-0 font-semibold tabular-nums">{fee.toLocaleString("ru-RU")} ₽</dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-muted-foreground">День загрузки в расчёт не входит. Рабочие дни считаем с понедельника по пятницу.</p>
          </div>
        </div>
      </section>

      <section id="how-to-release" className={sectionClass}>
        <div className={containerClass}>
          <h2 className={headingClass}>Как выпустить первый трек на стриминговых площадках</h2>
          <ol id="requirements" className="my-8 scroll-mt-24 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { title: "Подготовьте файлы", description: `Стерео WAV PCM, 44,1 кГц, 16 или 24 бита, меньше ${MAX_RELEASE_WAV_MIB} МиБ на трек. Обложка JPEG или PNG, ровно 3000 × 3000 пикселей, до 20 МиБ.` },
              { title: "Выберите тариф", description: "Создайте кабинет и подтвердите профиль. Оплатите нужное количество треков по Fix или оформите подписку." },
              { title: "Заполните заявку", description: "Загрузите треки и обложку. Укажите исполнителей, авторов и дату выхода. Отправьте релиз на модерацию." },
              { title: "Проверьте статус", description: "Откройте релиз в разделе «Дистрибуция». Если нужны правки, прочитайте комментарий модератора, откройте релиз, исправьте данные и отправьте заявку повторно." },
            ].map(({ title, description }, index) => (
              <li key={title} className="border-t border-border/60 pt-4">
                <h3 className="mb-2 text-lg font-semibold"><span className="mr-2 text-primary">{index + 1}.</span>{title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
              </li>
            ))}
          </ol>
          <p className="mb-5 max-w-3xl leading-relaxed text-muted-foreground">
            Если исходник в MP3, запросите WAV из проекта у звукорежиссёра. Простое переименование файла
            не меняет формат, а конвертация не восстанавливает потерянные данные. Если обложка прямоугольная,
            вернитесь к исходному макету и сделайте квадратную версию без растяжения.
          </p>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <Link className={linkClass} href="/tools/release-check">Проверить WAV и обложку</Link>
            <Link className={linkClass} href="/blog/kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah">
              Пошаговая инструкция для первого релиза
            </Link>
          </div>
        </div>
      </section>

      <section id="analytics" className={sectionClass}>
        <div className={`${containerClass} grid gap-8 lg:grid-cols-[2fr_3fr] lg:gap-16`}>
          <div className="space-y-4">
            <h2 className={headingClass}>Права, роялти и условия выпуска</h2>
            <p className="leading-relaxed text-muted-foreground">
              Сравнивайте прослушивания по площадкам и периодам в кабинете. В разделе финансов вы увидите отчёты,
              начисления и историю операций. Статистика показывает активность слушателей. Для начисления
              роялти нужен финансовый отчёт площадки, который может прийти позже.
            </p>
            <p className="leading-relaxed text-muted-foreground">
              Например, если трек вышел в конце месяца и деньги ещё не появились, проверьте период последнего
              отчёта. Если он заканчивается раньше премьеры, релиз в него не входит. Если нужный период уже
              учтён, сверьте площадку и ISRC записи. Для проверки отправьте эти данные в поддержку вместе с датами.
            </p>
            <div className="flex flex-wrap gap-4">
              <Link href="/tools/royalties" className={linkClass}>Рассчитать роялти по отчёту</Link>
              <Link href="/offer" className={linkClass}>Оферта и условия лицензии</Link>
            </div>
            <figure className="max-w-sm pt-3">
              <a href="/proofs/aduardo-bandlink.png" target="_blank" rel="noopener noreferrer" className="block">
                <Image src="/proofs/aduardo-bandlink.png" alt="Активность релиза Aduardo в BandLink" width={1024} height={1024}
                  sizes="(max-width: 420px) 90vw, 384px" className="w-full rounded-2xl" />
                <span className="mt-2 block text-sm underline underline-offset-4">Пример из BandLink: релиз Aduardo ↗</span>
              </a>
            </figure>
          </div>
          <div className="divide-y divide-border/60 border-y border-border/60">
            {DISTRIBUTION_POINTS.map(({ title, description, link }) => (
              <details key={title} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-5 font-semibold [&::-webkit-details-marker]:hidden">
                  {title}
                  <span aria-hidden className="text-xl text-primary group-open:rotate-45">+</span>
                </summary>
                <div className="space-y-3 pb-5 leading-relaxed text-muted-foreground">
                  <p>{description}</p>
                  {link && <Link className={linkClass} href={link.href}>{link.label}</Link>}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-border/40 py-14">
        <div className={`${containerClass} flex flex-wrap items-center justify-between gap-6`}>
          <h2 className={headingClass}>Готовы выпустить трек?</h2>
          <div className="flex flex-wrap items-center gap-5">
            <UploadLink />
            <Link href="/pricing" className={linkClass}>Сравнить тарифы</Link>
          </div>
        </div>
      </section>
    </main>
  )
}
