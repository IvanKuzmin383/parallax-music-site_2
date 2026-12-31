import { ArrowRight } from "lucide-react"
import Image from "next/image"
import home from "@/components/home/home-showcase.module.css"
import { trackGoal } from "@/lib/analytics"
import { releaseCostHref, type ReleaseGuide } from "@/lib/article-release-cost"

export function ReleaseAction({ guide, showPricing }: { guide: ReleaseGuide; showPricing: boolean }) {
  const track = (tool: "release-cost" | "pricing") =>
    trackGoal("cta_features_click", { location: "blog", tool, variant: guide.source })

  return (
    <aside
      aria-labelledby="article-release-title"
      className="group my-8 border-y border-[var(--home-line)] py-6 sm:py-8"
    >
      <div className="flex items-center gap-3">
        <Image
          src="/marketing/home-icons/pricing.webp"
          alt=""
          width={64}
          height={64}
          className="my-0! size-12 shrink-0 object-contain sm:size-16 motion-safe:transition-transform motion-safe:group-hover:-rotate-3 motion-safe:group-hover:scale-105"
        />
        <strong id="article-release-title" className="text-balance text-xl leading-tight tracking-tight sm:text-2xl">
          {guide.title}
        </strong>
      </div>
      <p className="mt-3 max-w-2xl text-pretty">{guide.text}</p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <a
          href={releaseCostHref}
          className={`${home.button} ${home.primaryAction} max-w-full text-balance text-white! no-underline! max-sm:w-full!`}
          onClick={() => track("release-cost")}
        >
          Рассчитать стоимость выпуска <ArrowRight aria-hidden />
        </a>
        {showPricing && (
          <a
            href="/pricing"
            className="inline-flex min-h-11 items-center justify-center font-medium text-foreground! underline decoration-white/35 underline-offset-4 hover:decoration-white max-sm:w-full"
            onClick={() => track("pricing")}
          >
            Сравнить тарифы
          </a>
        )}
      </div>
    </aside>
  )
}
