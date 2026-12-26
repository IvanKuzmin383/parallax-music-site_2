"use client"

import { useState, useMemo, type MouseEvent } from "react"
import {
  Music,
  Globe,
  Wallet,
  Check,
} from "lucide-react"
import * as AccordionPrimitive from "@radix-ui/react-accordion"
import { Minus, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { PromotionOrderDialog } from "@/components/promotion-order-dialog"
import { PARALLAX_EMAIL } from "@/lib/parallax-contacts"
import { useI18n } from "@/lib/i18n-context"
import { PartnerMarquee } from "@/components/partner-marquee"

const STIHI_VARIANTS = ["hear", "write", "worthy", "income"] as const
type StihiVariant = (typeof STIHI_VARIANTS)[number]

export function StihiLanding({ variantKey }: { variantKey?: string }) {
  const { t } = useI18n()
  const [orderOpen, setOrderOpen] = useState(false)
  const order = t.stihiLanding.orderDialog
  const openOrder = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    setOrderOpen(true)
  }

  const activeVariant = STIHI_VARIANTS.find((key) => key === variantKey) ?? (t.stihiLanding.defaultVariant as StihiVariant)
  const hero = t.stihiLanding.variants[activeVariant]

  const steps = t.stihiLanding.steps.items as Array<{
    id: string
    title: string
    description: string
  }>

  const faqItems = t.stihiLanding.faq.items as Array<{
    id: string
    question: string
    answer: string
  }>

  const expertiseItems = t.stihiLanding.expertise.items as Array<{
    id: string
    value: string
    label: string
  }>

  const pricingFeatures = useMemo(
    () => ({
      single: t.stihiLanding.pricing.single.features as string[],
      bundle: t.stihiLanding.pricing.bundle.features as string[],
    }),
    [t]
  )

  return (
    <>
      <section id="about-stihi" className="relative min-h-screen flex items-center justify-center overflow-hidden">
        <div className="container mx-auto px-4 z-10 text-center">
          <div className="max-w-4xl mx-auto space-y-8">
            <h1 className="text-balance whitespace-pre-line text-4xl font-bold leading-tight tracking-tight sm:text-5xl lg:text-6xl">
              {hero.title}
            </h1>
            <p className="text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto text-pretty whitespace-pre-line">
              {hero.subtitle}
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Button
                size="lg"
                className="uppercase tracking-wider bg-primary text-primary-foreground hover:bg-primary/90 px-8"
                asChild
              >
                <a href={"mailto:" + PARALLAX_EMAIL} onClick={openOrder}>{t.stihiLanding.hero.cta}</a>
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="uppercase tracking-wider px-8"
                asChild
              >
                <a href="#stihi-pricing">{t.stihiLanding.hero.ctaPricing}</a>
              </Button>
            </div>
          </div>

          <PartnerMarquee />
        </div>
      </section>

      <section className="py-24 bg-background">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mb-16">
            <h2 className="text-4xl md:text-6xl font-bold mb-6 text-foreground">{t.stihiLanding.benefits.title}</h2>
            <p className="text-lg text-muted-foreground text-pretty">{t.stihiLanding.benefits.description}</p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <Card className="p-6 bg-card border-border hover:border-primary transition-all duration-300 group">
              <div className="mb-4">
                <Music className="h-10 w-10 text-primary group-hover:scale-110 transition-transform" />
              </div>
              <h3 className="text-xl font-bold mb-3 uppercase tracking-wide">
                {t.stihiLanding.benefits.items.creation.title}
              </h3>
              <p className="text-muted-foreground leading-relaxed">
                {t.stihiLanding.benefits.items.creation.description}
              </p>
            </Card>

            <Card className="p-6 bg-card border-border hover:border-primary transition-all duration-300 group">
              <div className="mb-4">
                <Globe className="h-10 w-10 text-primary group-hover:scale-110 transition-transform" />
              </div>
              <h3 className="text-xl font-bold mb-3 uppercase tracking-wide">
                {t.stihiLanding.benefits.items.distribution.title}
              </h3>
              <p className="text-muted-foreground leading-relaxed">
                {t.stihiLanding.benefits.items.distribution.description}
              </p>
            </Card>

            <Card className="p-6 bg-card border-border hover:border-primary transition-all duration-300 group">
              <div className="mb-4">
                <Wallet className="h-10 w-10 text-primary group-hover:scale-110 transition-transform" />
              </div>
              <h3 className="text-xl font-bold mb-3 uppercase tracking-wide">
                {t.stihiLanding.benefits.items.royalties.title}
              </h3>
              <p className="text-muted-foreground leading-relaxed">
                {t.stihiLanding.benefits.items.royalties.description}
              </p>
            </Card>
          </div>
        </div>
      </section>

      <section className="py-24 bg-background/60 border-t border-border">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mb-12 mx-auto text-center">
            <h2 className="text-4xl md:text-5xl font-bold mb-6 text-foreground">{t.stihiLanding.expertise.title}</h2>
            <p className="text-lg text-muted-foreground text-pretty">{t.stihiLanding.expertise.description}</p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6 max-w-5xl mx-auto">
            {expertiseItems.map((item) => (
              <Card
                key={item.id}
                className="p-6 md:p-8 bg-card border-border text-center hover:border-primary/40 transition-colors"
              >
                <p className="text-3xl md:text-5xl font-bold text-primary tabular-nums">{item.value}</p>
                <p className="text-sm md:text-base text-muted-foreground mt-3 leading-snug">{item.label}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section className="py-24 bg-background border-t border-border">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mb-16">
            <h2 className="text-4xl md:text-6xl font-bold mb-6 text-foreground">{t.stihiLanding.steps.title}</h2>
            <p className="text-lg text-muted-foreground text-pretty">{t.stihiLanding.steps.description}</p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-5 gap-8">
            {steps.map((step, index) => (
              <div key={step.id} className="space-y-4">
                <div className="text-6xl font-bold text-primary opacity-50">0{index + 1}</div>
                <h3 className="text-2xl font-bold uppercase tracking-wide">{step.title}</h3>
                <p className="text-muted-foreground leading-relaxed">{step.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="stihi-pricing" className="py-24 bg-background border-t border-border">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mb-16 mx-auto text-center">
            <h2 className="text-4xl md:text-6xl font-bold mb-6 text-foreground">{t.stihiLanding.pricing.title}</h2>
            <p className="text-lg text-muted-foreground text-pretty">{t.stihiLanding.pricing.description}</p>
          </div>

          <div className="grid md:grid-cols-2 gap-8 max-w-4xl mx-auto">
            <Card className="p-8 bg-card border-border flex flex-col">
              <h3 className="text-2xl font-bold uppercase tracking-wide mb-2">
                {t.stihiLanding.pricing.single.title}
              </h3>
              <div className="mb-6">
                <span className="text-5xl font-bold text-primary">{t.stihiLanding.pricing.single.price}</span>
                <span className="text-2xl text-muted-foreground ml-2">
                  {t.stihiLanding.pricing.single.priceSuffix}
                </span>
              </div>
              <ul className="space-y-3 mb-8 flex-1">
                {pricingFeatures.single.map((feature) => (
                  <li key={feature} className="flex items-start gap-3 text-muted-foreground">
                    <Check className="size-5 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <Button
                size="lg"
                className="uppercase tracking-wider w-full"
                asChild
              >
                <a href={"mailto:" + PARALLAX_EMAIL} onClick={openOrder}>{t.stihiLanding.pricing.cta}</a>
              </Button>
            </Card>

            <Card className="p-8 bg-card border-primary relative flex flex-col">
              <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground text-xs uppercase tracking-wider font-bold px-4 py-1 rounded-full">
                {t.stihiLanding.pricing.bundle.popular}
              </span>
              <h3 className="text-2xl font-bold uppercase tracking-wide mb-2">
                {t.stihiLanding.pricing.bundle.title}
              </h3>
              <div className="mb-1">
                <span className="text-5xl font-bold text-primary">{t.stihiLanding.pricing.bundle.price}</span>
                <span className="text-2xl text-muted-foreground ml-2">
                  {t.stihiLanding.pricing.bundle.priceSuffix}
                </span>
              </div>
              <ul className="space-y-3 mb-8 flex-1 mt-6">
                {pricingFeatures.bundle.map((feature) => (
                  <li key={feature} className="flex items-start gap-3 text-muted-foreground">
                    <Check className="size-5 text-primary shrink-0 mt-0.5" aria-hidden />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <Button
                size="lg"
                className="uppercase tracking-wider w-full"
                asChild
              >
                <a href={"mailto:" + PARALLAX_EMAIL} onClick={openOrder}>{t.stihiLanding.pricing.cta}</a>
              </Button>
            </Card>
          </div>

          <p className="text-center text-sm text-muted-foreground mt-8">{t.stihiLanding.pricing.footnote}</p>
        </div>
      </section>

      <section className="py-20 bg-background border-t border-border">
        <div className="container mx-auto px-4 max-w-5xl">
          <h2 className="text-3xl md:text-5xl font-bold mb-6 text-foreground">{t.stihiLanding.faq.title}</h2>
          <p className="text-lg text-muted-foreground mb-8 max-w-3xl">{t.stihiLanding.faq.description}</p>
          <AccordionPrimitive.Root type="single" collapsible className="space-y-3">
            {faqItems.map((item) => (
              <AccordionPrimitive.Item
                key={item.id}
                value={item.id}
                className="rounded-2xl border border-border bg-card/60 data-[state=open]:bg-card/80"
              >
                <AccordionPrimitive.Header>
                  <AccordionPrimitive.Trigger className="group flex w-full items-center justify-between gap-4 p-5 text-left font-semibold text-base transition-colors hover:bg-muted/30 rounded-2xl [&[data-state=open]]:rounded-b-none">
                    <span>{item.question}</span>
                    <span className="flex size-8 shrink-0 items-center justify-center text-primary">
                      <Plus className="size-4 transition-transform group-data-[state=open]:hidden" aria-hidden />
                      <Minus className="size-4 hidden group-data-[state=open]:block" aria-hidden />
                    </span>
                  </AccordionPrimitive.Trigger>
                </AccordionPrimitive.Header>
                <AccordionPrimitive.Content className="overflow-hidden data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down">
                  <p className="px-5 pb-5 pt-0 text-sm text-muted-foreground whitespace-pre-line">{item.answer}</p>
                </AccordionPrimitive.Content>
              </AccordionPrimitive.Item>
            ))}
          </AccordionPrimitive.Root>
        </div>
      </section>

      <section className="py-24 bg-background border-t border-border">
        <div className="container mx-auto px-4 text-center">
          <div className="max-w-2xl mx-auto space-y-6">
            <h2 className="text-4xl md:text-5xl font-bold text-foreground">{t.stihiLanding.finalCta.title}</h2>
            <p className="text-lg text-muted-foreground">{t.stihiLanding.finalCta.description}</p>
            <Button
              size="lg"
              className="uppercase tracking-wider bg-primary text-primary-foreground hover:bg-primary/90 px-12"
              asChild
            >
              <a href={"mailto:" + PARALLAX_EMAIL} onClick={openOrder}>{t.stihiLanding.finalCta.cta}</a>
            </Button>
          </div>
        </div>
      </section>

      <PromotionOrderDialog
        open={orderOpen}
        onOpenChange={setOrderOpen}
        prefillMessage={order.prefillMessage}
        title={order.title}
        description={order.description}
      />
    </>
  )
}
