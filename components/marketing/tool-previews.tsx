"use client"

import Image from "next/image"
import { useState } from "react"
import { Check } from "lucide-react"
import { playsToEarningsRub, PUBLICKA_RATE_RUB } from "@/lib/publicka-shared"
import { MasteringComparePlayer } from "@/components/home/mastering-compare-player"
import type { ExtraServiceSlug } from "@/lib/marketing/extra-service-pages"
import styles from "./tool-hero.module.css"

function StudioExample() {
  const [vocal, setVocal] = useState(true)
  return <>
    <h2>Пример задания для студии</h2>
    <div className={styles.toggle}>
      <button type="button" aria-pressed={vocal} onClick={() => setVocal(true)}>С вокалом</button>
      <button type="button" aria-pressed={!vocal} onClick={() => setVocal(false)}>Инструментал</button>
    </div>
    <p aria-live="polite" className={styles.idea}>{vocal
      ? "Инди-поп, 96 BPM. Мягкий женский вокал, гитара и негромкие барабаны. В припеве добавить второй голос."
      : "Электронный трек без вокала, 110 BPM. Начать с мягкого синтезатора, постепенно добавить плотный бас и ударные."}</p>
    <p>{vocal ? "В студии можно добавить свой текст и разделить его на куплеты и припев." : "Для инструментала достаточно описания звучания."}</p>
  </>
}

function BusinessExample() {
  const [plays, setPlays] = useState(10000)
  return <>
    <h2>Пример начисления</h2>
    <label className="grid gap-3">
      <span>Учтённые воспроизведения</span>
      <strong className="text-2xl tabular-nums">{plays.toLocaleString("ru-RU")}</strong>
      <input type="range" min="0" max="100000" step="1000" value={plays} className="w-full accent-[var(--home-accent)]"
        aria-label="Учтённые воспроизведения" onChange={e => setPlays(e.target.valueAsNumber)} />
    </label>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-4">
      <span>{PUBLICKA_RATE_RUB.toLocaleString("ru-RU")} ₽ за воспроизведение</span>
      <output className="text-2xl font-bold">{playsToEarningsRub(plays).toLocaleString("ru-RU")} ₽</output>
    </div>
    <p>Число воспроизведений в примере условное. Фактические начисления появятся в кабинете.</p>
  </>
}

function SnippetExample() {
  const [cover, setCover] = useState("01")
  return <div className={styles.snippet}>
    <div className={styles.story}>
      <Image src={"/aicover/example-" + cover + ".webp"} alt="" fill unoptimized className="object-cover opacity-40 blur-xl" />
      <Image src={"/aicover/example-" + cover + ".webp"} alt="Обложка в макете сниппета" width={180} height={180}
        unoptimized className="relative w-3/4 rounded-lg" />
      <span className="relative text-sm font-semibold">Новый сингл</span>
    </div>
    <div className="grid gap-4">
      <h2>Макет сниппета</h2>
      <p>Вертикальное видео 9:16. Выберите обложку для примера.</p>
      <div className="flex flex-wrap gap-2">
        {["01", "03", "06"].map((id, i) => <button key={id} type="button" aria-pressed={cover === id}
          className="cursor-pointer rounded-lg border-2 border-transparent p-0.5 aria-pressed:border-[#ff526d]"
          aria-label={"Обложка " + (i + 1)} onClick={() => setCover(id)}>
          <Image unoptimized src={"/aicover/example-" + id + ".webp"} alt="" width={40} height={40} className="rounded" />
        </button>)}
      </div>
    </div>
  </div>
}

export function ToolPreview({ slug }: { slug: ExtraServiceSlug | "ai-mastering" }) {
  return <section className={styles.demo}>
    {slug === "snippets" ? <SnippetExample />
      : slug === "music-generation" ? <StudioExample />
      : slug === "business-music" ? <BusinessExample />
      : slug === "music-video" ? <>
        <h2>Перед отправкой клипа</h2>
        <ul className="grid gap-4">
          {["Загрузите готовый клип на диск", "Проверьте доступ к скачиванию по ссылке", "Выберите дату публикации", "Укажите начало превью в секундах"].map(line =>
            <li className="flex gap-3" key={line}><Check size={18} className="mt-1 shrink-0 text-primary" />{line}</li>)}
        </ul>
        <p>Для публикации понадобятся права на запись и видеоряд.</p>
      </> : <>
        <h2>До и после мастеринга</h2>
        <p>Включите фрагмент и переключайте версии. Воспроизведение продолжится с того же места.</p>
        <MasteringComparePlayer beforeLabel="До" afterLabel="После" />
      </>}
  </section>
}
