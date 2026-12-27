"use client"

import Link from "next/link"
import { ToolIntro } from "@/components/public-tools/tool-intro"
import { Check, Music2, Shield, Sparkles, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { SlowedReverbEditor } from "@/components/tools/slowed-reverb-editor"
import { dashboardGlassPanelClass } from "@/components/cabinet/dashboard/dashboard-glass"
import { cn } from "@/lib/utils"

const BENEFITS = [
  {
    icon: Upload,
    title: "Без регистрации",
    text: "Загрузите трек, выберите пресет и скачайте WAV сразу на этой странице",
  },
  {
    icon: Shield,
    title: "Файл остаётся у вас",
    text: "Обработка в браузере: аудио не уходит и не хранится на нашем сервере",
  },
  {
    icon: Sparkles,
    title: "Пресеты под жанр",
    text: "Slowed, Reverb и Nightcore - или настройте скорость, басы и реверб сами",
  },
  {
    icon: Music2,
    title: "Дальше - релиз",
    text: "Понравилась версия? Создайте кабинет и выпустите её на стриминги",
  },
] as const

const STEPS = [
  "Выберите аудиофайл (WAV, MP3, M4A, FLAC, OGG)",
  "Включите пресет Slowed, Reverb или Nightcore - или крутите параметры",
  "Послушайте превью и скачайте готовый WAV бесплатно",
] as const

const FAQ = [
  {
    q: "Нужна ли регистрация, чтобы сделать Slowed / Reverb / Nightcore?",
    a: "Нет. На этой странице инструмент полностью бесплатный и работает без аккаунта. Регистрация нужна только если хотите выпустить версию на площадки.",
  },
  {
    q: "Куда сохраняется мой трек?",
    a: "Никуда не сохраняется. Файл читается и обрабатывается в вашем браузере, результат скачивается как WAV. Мы не храним копию на диске.",
  },
  {
    q: "Чем Nightcore отличается от Slowed?",
    a: "Nightcore ускоряет трек и поднимает тон. Slowed замедляет и обычно добавляет басы и пространство. Reverb усиливает «зальный» хвост. Пресеты можно править слайдерами.",
  },
  {
    q: "Можно ли выпустить эту версию на Spotify и Яндекс Музыку?",
    a: "Да. Создайте кабинет Parallax Music, загрузите скачанный WAV как релиз и отправьте на модерацию. Дистрибуция доступна после регистрации.",
  },
  {
    q: "Это законно для чужих треков?",
    a: "Используйте только материалы, на которые у вас есть права, или свои треки. Инструмент не снимает ответственность за авторские права.",
  },
] as const

export function SlowedReverbLanding() {
  return (
    <div data-page-width data-page-start="nav" className="pm-tools-page">
      <ToolIntro title="Slowed / Reverb / Nightcore онлайн"
        description="Замедлите песню и добавьте реверберацию или ускорьте трек в режиме Nightcore. Настройте бас, сравните звук и скачайте WAV. Файл остаётся на устройстве." />
      <section id="editor" className={cn(dashboardGlassPanelClass, "p-4 sm:p-6")}>
        <SlowedReverbEditor source="public" />
      </section>

      <section className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {BENEFITS.map((item) => {
          const Icon = item.icon
          return (
            <div key={item.title} className={cn(dashboardGlassPanelClass, "space-y-2 p-4")}>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/25">
                <Icon className="h-4 w-4 text-primary" />
              </div>
              <p className="font-medium">{item.title}</p>
              <p className="text-sm text-muted-foreground">{item.text}</p>
            </div>
          )
        })}
      </section>

      <section className="mt-10 space-y-4">
        <h2 className="text-lg font-semibold">Как сделать Slowed / Reverb / Nightcore</h2>
        <ol className="grid gap-3 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step} className={cn(dashboardGlassPanelClass, "flex gap-3 p-4")}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                {index + 1}
              </span>
              <p className="text-sm leading-relaxed text-muted-foreground">{step}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className={cn(dashboardGlassPanelClass, "mt-10 space-y-4 p-5 sm:p-6")}>
        <h2 className="text-lg font-semibold">Выпустите версию на стриминги</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Проверьте, остались ли слова разборчивыми после обработки. В инструкции о том,{" "}
          <Link className="underline underline-offset-4" href="/blog/kak-sdelat-slowed-reverb">как сделать Slowed + Reverb</Link>{" "}
          разобраны настройки скорости и реверберации. Если у вас есть права на выпуск этой версии, проверьте{" "}
          <Link className="underline underline-offset-4" href="/tools/release-check">WAV и обложку</Link> перед отправкой на площадки.
        </p>
        <ul className="space-y-2 text-sm text-muted-foreground">
          {[
            "Скачанный WAV готов к загрузке в кабинет",
            "Роялти без комиссии дистрибьютора на тарифах сервиса",
            "Один кабинет для релизов, статистики и инструментов",
          ].map((line) => (
            <li key={line} className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3 pt-1">
          <Button asChild>
            <Link href="/cabinet?tab=register">Создать кабинет</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/distribution">О дистрибуции</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/features/online-mastering">Мастеринг онлайн</Link>
          </Button>
        </div>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="text-lg font-semibold">Частые вопросы</h2>
        <Accordion type="single" collapsible className="w-full">
          {FAQ.map((item, index) => (
            <AccordionItem key={item.q} value={`faq-${index}`}>
              <AccordionTrigger className="text-left text-sm sm:text-base">{item.q}</AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground">{item.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>
    </div>
  )
}
