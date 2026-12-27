import type { ReactNode } from "react"
import Image from "next/image"
import Link from "next/link"
import { ArrowUpRight, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import styles from "./catalog-card.module.css"

export const cabinetCatalogGridClass = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"

export function CabinetCatalogCard({
  href,
  title,
  description,
  icon: Icon,
  artworkPlacement = "background",
  price,
  soon,
}: {
  href: string
  title: string
  description: string
  icon: LucideIcon | string
  artworkPlacement?: "background" | "corner"
  price?: ReactNode
  soon?: boolean
}) {
  const corner = typeof Icon === "string" && artworkPlacement === "corner"

  return (
    <Link
      href={href}
      data-interactive
      className={cn(
        "cabinet-panel group flex h-full flex-col rounded-xl p-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        typeof Icon === "string" && styles.artworkCard,
      )}
    >
      {typeof Icon === "string" && (
        <span className={cn(styles.artwork, corner && styles.corner)} aria-hidden="true">
          <Image src={Icon} alt="" width={512} height={512} unoptimized className={styles.image} />
        </span>
      )}
      <div className={cn("flex items-start justify-between gap-3", corner ? "min-h-4" : "min-h-10")}>
        {typeof Icon !== "string" && (
          <span className={cn(
            "grid size-10 shrink-0 place-items-center rounded-lg",
            soon ? "bg-amber-500/10 text-amber-700 dark:text-amber-300" : "bg-primary/10 text-primary",
          )}>
            <Icon aria-hidden="true" className="size-5" />
          </span>
        )}
        <ArrowUpRight aria-hidden="true" className="ml-auto size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
      </div>
      <div className="mt-3 flex flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold leading-snug">{title}</h3>
          {soon && (
            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
              Скоро
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {price != null && (
        <p className={cn("text-sm font-medium", corner ? "mt-9 pe-16" : "mt-3")}>{price}</p>
      )}
    </Link>
  )
}
