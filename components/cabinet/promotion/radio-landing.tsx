"use client"

import { useCallback, useId, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { toast } from "sonner"
import {
  ArrowLeft,
  FileCheck2,
  Radio,
  Sparkles,
} from "lucide-react"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { PromotionFreeConsultButton } from "@/components/cabinet/promotion/promotion-free-consult-button"
import { openCabinetSupportChat } from "@/components/cabinet/support/cabinet-support-chat"
import {
  getCabinetServiceHubBackLabel,
  getCabinetServiceHubHref,
} from "@/lib/cabinet/service-back"
import type { ServiceCatalogEntry } from "@/lib/cabinet/services-catalog"
import { ServicePriceText } from "@/components/cabinet/shared/service-price-text"
import {
  CabinetOnly,
  PublicOrderGate,
  useIsPublicLanding,
  useOrderAction,
} from "@/components/cabinet/shared/service-landing-mode"
import { cn } from "@/lib/utils"

const INCLUDE_CARDS = [
  {
    icon: Sparkles,
    title: "Подготовка материалов",
    body: "Уточним информацию о треке и подготовим материалы для подачи на радиостанции",
  },
  {
    icon: Radio,
    title: "Подача на ротацию",
    body: "Отправим трек на согласованные радиостанции. Попадание в эфир не гарантируется",
  },
  {
    icon: FileCheck2,
    title: "Отчёт по результату",
    body: "Если трек выйдет в эфир, покажем статистику проигрываний и станций",
  },
] as const

const PROCESS_STEPS = [
  {
    title: "Оставьте заявку",
    body: "Укажите название релиза, ссылку на трек и пожелания",
  },
  {
    title: "Уточним детали",
    body: "Менеджер свяжется с вами и обсудит условия, стоимость и станции",
  },
  {
    title: "Подадим на ротацию",
    body: "Подготовим материалы и отправим трек на согласованные радиостанции",
  },
  {
    title: "Сообщим о результате",
    body: "Расскажем, чем закончилась подача. Гарантии эфира нет",
  },
] as const

const PREPARE_ITEMS = [
  "Название релиза или проекта",
  "Ссылку на трек, если она есть",
  "Пожелания к ротации и контакт для связи",
] as const

const FAQ_ITEMS = [
  {
    q: "Это гарантированная ротация?",
    a: "Нет. Это заявка на подачу трека на радиостанции. Решение о включении в эфир принимают станции. Гарантированного попадания нет",
  },
  {
    q: "Что входит в услугу?",
    a: "Подготовка материалов, подача трека на согласованные радиостанции и отчёт, если трек вышел в эфир",
  },
  {
    q: "Нужно ли сейчас оплачивать?",
    a: "Сейчас заявка предварительная. Менеджер свяжется с вами, чтобы уточнить детали и условия",
  },
  {
    q: "Какие сроки?",
    a: "Сроки зависят от станций и согласованных условий. Конкретный срок уточним перед оформлением",
  },
] as const

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

function scrollToId(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" })
}

const STATS_TRACKS = [
  { title: "Midnight Drive", plays: "1 248", stations: "14" },
  { title: "Neon Horizon", plays: "892", stations: "9" },
  { title: "City Lights", plays: "634", stations: "7" },
] as const

const STATS_STATIONS = [
  { name: "Радио Energy", plays: "412" },
  { name: "Новое Радио", plays: "287" },
  { name: "DFM", plays: "196" },
  { name: "Love Radio", plays: "154" },
] as const

function RadioRotationStatsSample() {
  return (
    <div className="mx-auto w-full max-w-[26rem]">
      <div
        className={cn(
          "overflow-hidden rounded-[12px] border border-zinc-200 bg-white text-zinc-900",
          "shadow-[0_20px_48px_-20px_rgba(0,0,0,0.45)]",
          "rotate-[0.6deg] sm:rotate-[1deg]",
        )}
      >
        <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
              Parallax / Радио
            </p>
            <p className="mt-0.5 text-sm font-semibold tracking-tight text-zinc-900">
              Сводка по ротации
            </p>
          </div>
          <span className="shrink-0 rounded-md border border-[#F01F43]/20 bg-[#F01F43]/8 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#F01F43]">
            Пример
          </span>
        </div>

        <div className="space-y-4 px-4 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-400">
              Сводка по трекам
            </p>
            <div className="mt-2 overflow-hidden rounded-lg border border-zinc-100">
              <div className="grid grid-cols-[1fr_4.5rem_4.5rem] gap-2 bg-zinc-50 px-3 py-1.5 text-[10px] font-medium uppercase tracking-wide text-zinc-400">
                <span>Трек</span>
                <span className="text-right">Проигрывания</span>
                <span className="text-right">Станции</span>
              </div>
              {STATS_TRACKS.map((row) => (
                <div
                  key={row.title}
                  className="grid grid-cols-[1fr_4.5rem_4.5rem] gap-2 border-t border-zinc-100 px-3 py-2 text-[12px]"
                >
                  <span className="truncate font-medium text-zinc-800">{row.title}</span>
                  <span className="text-right tabular-nums text-zinc-600">{row.plays}</span>
                  <span className="text-right tabular-nums text-zinc-600">{row.stations}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-400">
              Сводка по станциям
            </p>
            <div className="mt-2 overflow-hidden rounded-lg border border-zinc-100">
              <div className="grid grid-cols-[1fr_5rem] gap-2 bg-zinc-50 px-3 py-1.5 text-[10px] font-medium uppercase tracking-wide text-zinc-400">
                <span>Станция</span>
                <span className="text-right">Проигрывания</span>
              </div>
              {STATS_STATIONS.map((row) => (
                <div
                  key={row.name}
                  className="grid grid-cols-[1fr_5rem] gap-2 border-t border-zinc-100 px-3 py-2 text-[12px]"
                >
                  <span className="truncate font-medium text-zinc-800">{row.name}</span>
                  <span className="text-right tabular-nums text-zinc-600">{row.plays}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        Пример отчёта, если трек вышел в эфир
      </p>
    </div>
  )
}

export function RadioLanding({ service }: { service: ServiceCatalogEntry }) {
  const pathname = usePathname()
  const backHref = getCabinetServiceHubHref(pathname)
  const backLabel = getCabinetServiceHubBackLabel(backHref, "Назад к услугам")
  const formPanelId = useId()
  const statusId = useId()

  const [projectName, setProjectName] = useState("")
  const [trackLink, setTrackLink] = useState("")
  const [comment, setComment] = useState("")
  const [fieldErrors, setFieldErrors] = useState<{
    projectName?: string
    trackLink?: string
  }>({})
  const [submitting, setSubmitting] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  const features = service.features
  const priceKey = service.priceKey ?? "radio"
  const priceFallback = service.priceLabel

  const isPublic = useIsPublicLanding()
  const openOrderForm = useOrderAction(
    useCallback(() => {
      requestAnimationFrame(() => {
        scrollToId("radio-order")
        window.setTimeout(() => {
          document.getElementById("radio-project")?.focus()
        }, 280)
      })
    }, []),
  )

  const submitRequest = useCallback(async () => {
    if (!service.paymentEndpoint) {
      toast.error("Заявка пока недоступна")
      return
    }

    const nextErrors: { projectName?: string; trackLink?: string } = {}
    if (!projectName.trim()) {
      nextErrors.projectName = "Укажите название релиза или проекта"
    }
    const link = trackLink.trim()
    if (link && !isHttpUrl(link)) {
      nextErrors.trackLink = "Укажите корректную ссылку (http или https)"
    }
    setFieldErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      toast.error(nextErrors.projectName || nextErrors.trackLink || "Заполните обязательные поля")
      scrollToId("radio-order")
      return
    }

    setSubmitting(true)
    setStatusMessage(null)
    try {
      const res = await fetch(service.paymentEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          trackTitle: projectName.trim(),
          trackLink: link || undefined,
          comment: comment.trim(),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        message?: string
        stub?: boolean
      }
      if (!res.ok) {
        toast.error(data.error || "Не удалось отправить заявку")
        return
      }
      const successText =
        typeof data.message === "string" && data.message
          ? data.message
          : "Заявку получили. В ближайшее время менеджер свяжется с вами, чтобы уточнить детали."
      toast.success(successText)
      setStatusMessage(successText)
      setProjectName("")
      setTrackLink("")
      setComment("")
      setFieldErrors({})
    } catch {
      toast.error("Ошибка при отправке заявки")
    } finally {
      setSubmitting(false)
    }
  }, [service.paymentEndpoint, projectName, trackLink, comment])

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1200px] space-y-10 pb-10 md:space-y-14">
      <CabinetOnly>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" size="sm" className="-ml-2 gap-1.5" asChild>
            <Link href={backHref}>
              <ArrowLeft className="h-4 w-4" />
              {backLabel}
            </Link>
          </Button>
          <div className="flex flex-wrap gap-2">
            <PromotionFreeConsultButton prefillMessage="Здравствуйте! Нужна бесплатная консультация по ротации на радио." />
            <Button type="button" variant="outline" size="sm" onClick={() => openCabinetSupportChat()}>
              Задать вопрос
            </Button>
          </div>
        </div>
      </CabinetOnly>

      {/* A. Hero */}
      <section className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-10">
        <div className="min-w-0 space-y-5">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Ротация на радио
          </p>
          <h1 className="text-[2rem] font-bold leading-[1.08] tracking-tight break-words sm:text-4xl md:text-5xl lg:text-[3.25rem]">
            <span className="text-foreground">Подадим трек </span>
            <span className="text-[#F01F43]">на радиостанции</span>
          </h1>
          <p className="max-w-xl text-[15px] leading-relaxed text-muted-foreground md:text-base">
            Подготовим материалы и отправим трек на согласованные станции. Это заявка на ротацию -
            попадание в эфир не гарантируется. Если трек выйдет в эфир, покажем статистику
          </p>
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                <ServicePriceText priceKey={priceKey} fallback={priceFallback} />
              </p>
              <p className="text-sm text-muted-foreground">За один трек</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <Button
                size="lg"
                className="h-11 min-h-11 bg-[#F01F43] px-5 text-white hover:bg-[#F01F43]/90"
                onClick={openOrderForm}
              >
                Оставить заявку
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="h-11 min-h-11 px-5"
                onClick={() => scrollToId("radio-include")}
              >
                Что я получу
              </Button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Предварительная заявка. Оплата сейчас не списывается. Гарантии эфира нет
            </p>
          </div>
        </div>
        <div className="min-w-0 overflow-x-hidden pt-1 lg:pt-0">
          <RadioRotationStatsSample />
        </div>
      </section>

      {/* B. Include */}
      <section id="radio-include" className="scroll-mt-20 space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Что входит
          </p>
          <h2 className="text-2xl font-semibold tracking-tight md:text-[1.75rem]">
            От подготовки до подачи
          </h2>
          <p className="max-w-2xl text-[15px] text-muted-foreground">
            Понятный состав услуги без обещания гарантированного эфира
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {INCLUDE_CARDS.map((card) => {
            const Icon = card.icon
            return (
              <div
                key={card.title}
                className="rounded-[12px] border border-border bg-card/80 px-4 py-4"
              >
                <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-lg bg-[#F01F43]/12 text-[#F01F43]">
                  <Icon className="h-4 w-4" aria-hidden />
                </div>
                <h3 className="text-base font-semibold tracking-tight text-foreground">
                  {card.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{card.body}</p>
              </div>
            )
          })}
        </div>
      </section>

      {/* C. Process + order */}
      <section
        id="radio-order"
        className="scroll-mt-20 grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start"
      >
        <div id="radio-process" className="scroll-mt-20 space-y-5">
          <h2 className="text-2xl font-semibold tracking-tight md:text-[1.75rem]">
            Начнём с вашего релиза
          </h2>
          <ol className="space-y-4">
            {PROCESS_STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F01F43]/15 text-xs font-semibold text-[#F01F43]">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{step.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="rounded-[12px] border border-border bg-card/60 px-4 py-4">
            <p className="text-sm font-semibold text-foreground">Что подготовить</p>
            <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
              {PREPARE_ITEMS.map((item) => (
                <li key={item} className="flex gap-2">
                  <span className="text-[#F01F43]" aria-hidden>
                    ·
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <aside className="rounded-[12px] border border-[#F01F43]/25 bg-card/80 p-5 shadow-sm lg:sticky lg:top-4">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold tracking-tight text-foreground">
              Ротация на радио
            </h3>
            <p className="mt-2 text-2xl font-bold text-[#F01F43]">
              <ServicePriceText priceKey={priceKey} fallback={priceFallback} />
            </p>
            <p className="mt-1 text-sm text-muted-foreground">За один трек. Без гарантии эфира</p>
          </div>

          <ul className="mt-5 space-y-2 border-t border-border pt-4 text-sm text-muted-foreground">
            {features.map((feature) => (
              <li key={feature} className="flex gap-2">
                <span className="text-[#F01F43]" aria-hidden>
                  ·
                </span>
                <span>{feature.endsWith(".") ? feature : `${feature}.`}</span>
              </li>
            ))}
          </ul>

          {isPublic ? <PublicOrderGate className="mt-5 border-0 bg-transparent p-0 sm:p-0" /> : (
          <div id={formPanelId} className="mt-5 space-y-3 border-t border-border pt-5">
            <h4 className="text-base font-semibold text-foreground">Заявка на услугу</h4>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Сейчас собираем предварительные заявки. После отправки менеджер свяжется с вами, чтобы
              уточнить детали
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="radio-project">Название релиза / проекта</Label>
              <Input
                id="radio-project"
                value={projectName}
                onChange={(e) => {
                  setProjectName(e.target.value)
                  if (fieldErrors.projectName) {
                    setFieldErrors((prev) => ({ ...prev, projectName: undefined }))
                  }
                }}
                placeholder="Мой сингл"
                className="text-base md:text-sm"
                aria-invalid={Boolean(fieldErrors.projectName)}
                disabled={submitting}
              />
              {fieldErrors.projectName ? (
                <p className="text-xs text-[#F01F43]">{fieldErrors.projectName}</p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="radio-link">Ссылка на трек</Label>
              <Input
                id="radio-link"
                value={trackLink}
                onChange={(e) => {
                  setTrackLink(e.target.value)
                  if (fieldErrors.trackLink) {
                    setFieldErrors((prev) => ({ ...prev, trackLink: undefined }))
                  }
                }}
                placeholder="https://…"
                className="text-base md:text-sm"
                aria-invalid={Boolean(fieldErrors.trackLink)}
                disabled={submitting}
              />
              {fieldErrors.trackLink ? (
                <p className="text-xs text-[#F01F43]">{fieldErrors.trackLink}</p>
              ) : (
                <p className="text-xs text-muted-foreground">Можно оставить пустым, если ссылки ещё нет</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="radio-comment">Комментарий</Label>
              <Textarea
                id="radio-comment"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Пожелания к ротации"
                rows={3}
                className="text-base md:text-sm"
                disabled={submitting}
              />
            </div>
            <Button
              type="button"
              className="h-11 min-h-11 w-full bg-[#F01F43] text-white hover:bg-[#F01F43]/90"
              disabled={submitting}
              onClick={() => void submitRequest()}
            >
              {submitting ? "Отправляем…" : service.interestCtaLabel || "Отправить заявку"}
            </Button>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Это предварительная заявка. Оплата сейчас не списывается
            </p>
            <div id={statusId} role="status" aria-live="polite" className="sr-only">
              {statusMessage}
            </div>
            {statusMessage ? (
              <p className="rounded-[10px] border border-border bg-muted/60 px-3 py-2.5 text-sm leading-relaxed text-foreground">
                {statusMessage}
              </p>
            ) : null}
          </div>
          )}
        </aside>
      </section>

      {/* D. FAQ */}
      <section id="faq" className="scroll-mt-20 space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Перед оформлением
          </p>
          <h2 className="text-2xl font-semibold tracking-tight md:text-[1.75rem]">
            Что важно знать
          </h2>
        </div>
        <Accordion
          type="single"
          collapsible
          className="w-full rounded-[12px] border border-border px-4"
        >
          {FAQ_ITEMS.map((item, i) => (
            <AccordionItem key={item.q} value={`radio-faq-${i}`}>
              <AccordionTrigger className="text-left text-[15px]">{item.q}</AccordionTrigger>
              <AccordionContent className="text-sm leading-relaxed text-muted-foreground">
                {item.a}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
        <CabinetOnly>
          <Button
            type="button"
            variant="outline"
            className="h-11 min-h-11"
            onClick={() => openCabinetSupportChat()}
          >
            Задать вопрос
          </Button>
        </CabinetOnly>
      </section>
    </div>
  )
}
