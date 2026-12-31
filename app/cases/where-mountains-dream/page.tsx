import Link from "next/link"
import { getCaseStudyBySlug } from "@/data/cases"
import { buildCaseStudyMetadata } from "@/lib/case-seo"
import { CaseStudyLayout } from "@/components/case-study-layout"
import { CaseStudyJsonLd } from "@/components/case-study-json-ld"
import { CaseColumns, CaseFigure, CaseSection, CaseStatGrid, CaseTable } from "@/components/case-study-blocks"

const slug = "where-mountains-dream"
const report = getCaseStudyBySlug(slug)!

export const metadata = buildCaseStudyMetadata(slug, report)

// Цифры и диаграммы из исходного отчёта от 06.06.2026 (до 9faeeb9).
export default function WhereMountainsDreamCasePage() {
  return (
    <>
      <CaseStudyJsonLd slug={slug} meta={report} />
      <CaseStudyLayout
        meta={report}
        metrics={[
          { label: "Показы рекламы", value: "330 865" },
          { label: "Клики по рекламе", value: "8 355" },
          { label: "Расход", value: "16 956 ₽" },
          { label: "Слушатели VK Музыки", value: "302" },
        ]}
      >
        <CaseSection title="Как мы представили запись слушателям">
          <p>
            С 29 мая по 4 июня 2026 года мы продвигали произведение Дмитрия Крюкова
            «Where the Mountains Dream», записанное с живым симфоническим оркестром.
            Нам было интересно, что привлечёт людей за пределами привычной аудитории академической музыки.
          </p>
          <p>
            В одних объявлениях мы рассказывали о композиторе и оркестре. В других предлагали послушать
            музыку вечером, когда хочется тишины. В VK проверили два пути от объявления к записи.
            Можно было сразу включить трек внутри VK или перейти на BandLink и выбрать свой музыкальный сервис.
          </p>
        </CaseSection>

        <CaseSection title="Сравнение рекламных кампаний">
          <CaseTable
            headers={["Кампания", "Расход", "Показы", "Клики", "CTR", "Результат"]}
            rows={[
              ["VK с переходом на BandLink", "3 592 ₽", "156 096", "2 506", "1,61%", "2 506 кликов"],
              ["VK с запуском трека", "4 604 ₽", "54 711", "703", "1,28%", "188 стартов"],
              ["Яндекс Директ", "8 760 ₽", "120 058", "5 146", "4,29%", "879 конверсий"],
            ]}
            caption="Данные VK Ads и Яндекс Директа за неделю. CTR показывает долю показов с кликом."
          />
          <p>
            Один переход из VK на страницу с выбором сервиса стоил в среднем 1,43 ₽.
            В кампании с прослушиванием внутри VK один запуск трека обошёлся в 24,49 ₽.
            Это разные действия. По первому показателю нельзя сказать, сколько людей в итоге включили музыку.
            Для отчёта по Директу отдельно учитывались конверсии рекламного кабинета.
          </p>
        </CaseSection>

        <CaseSection title="Какие объявления привели к прослушиванию">
          <p>
            В кампании с запуском записи внутри VK больше всего стартов принесло объявление
            «Музыка для внутреннего спокойствия». На него потратили 823,77 ₽.
            Объявление с именем композитора обошлось в 1 163,68 ₽ и привело к 31 запуску.
          </p>
          <CaseTable
            headers={["Объявление в VK", "Показы", "Клики", "Старты", "Цена старта"]}
            rows={[
              ["Музыка для внутреннего спокойствия", "10 091", "183", "65", "12,67 ₽"],
              ["Услышь первым", "12 841", "168", "38", "22,21 ₽"],
              ["Оркестровое произведение Дмитрия Крюкова", "8 901", "69", "31", "37,54 ₽"],
              ["Когда хочется исчезнуть из шума", "4 617", "73", "18", "16,17 ₽"],
              ["Настоящий симфонический оркестр", "4 744", "57", "11", "28,29 ₽"],
            ]}
            caption="Пять объявлений из кампании VK Ads с запуском трека."
          />
          <p>
            В кампании с переходом на BandLink фраза «Пространство, тишина и оркестр» собрала 1 106 кликов.
            В Яндекс Директе два объявления со словами «погрузиться» и «внутреннего спокойствия»
            вместе дали 487 из 879 конверсий. Для следующего запуска мы бы сравнили эти формулировки
            на одинаковых аудиториях и с одним целевым действием.
          </p>
        </CaseSection>

        <CaseSection title="Что показали BandLink и VK Музыка">
          <CaseStatGrid columns={2} items={[
            { value: "5 315", label: "Просмотры страницы BandLink" },
            { value: "2 421", label: "Клики на странице BandLink" },
            { value: "302", label: "Уникальные слушатели в VK Музыке" },
            { value: "58", label: "Добавления в библиотеку в VK Музыке" },
          ]} />
          <CaseColumns>
            <CaseFigure
              src="/cases/where-mountains-dream/vk-music-sources.webp"
              alt="Доля слушателей по источникам в VK Музыке"
              caption="Из ленты новостей пришли 73,6% слушателей."
            />
            <CaseFigure
              src="/cases/where-mountains-dream/bandlink-services.webp"
              alt="Распределение переходов с BandLink по музыкальным сервисам"
              caption="Клики на кнопки сервисов за семь дней по данным BandLink."
            />
          </CaseColumns>
          <p>
            В статистику VK Музыки входят все слушатели релиза за неделю. Человек мог услышать трек
            из репоста или открыть его самостоятельно. Чтобы оценить вклад рекламы, нужно также
            сравнить динамику до запуска и после завершения кампании.
          </p>
          <p>
            Подробнее о форматах продвижения в
            {" "}<Link className="font-medium underline underline-offset-4" href="/promotion/vk-ads">VK Ads</Link>
            {" "}и{" "}<Link className="font-medium underline underline-offset-4" href="/promotion/yandex-direct">Яндекс Директе</Link>.
          </p>
        </CaseSection>
      </CaseStudyLayout>
    </>
  )
}
