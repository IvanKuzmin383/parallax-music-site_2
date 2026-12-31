import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** Контрастный блок цены: без green/white, читается в light и dark кабинете. */
export function AddonPriceBanner({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "rounded-md border border-border bg-zinc-100 p-3 text-zinc-900",
        "[[data-cabinet-theme=dark]_&]:bg-zinc-800/55 [[data-cabinet-theme=dark]_&]:text-zinc-100",
        className,
      )}
    >
      {children}
    </div>
  )
}

export function AddonPriceLabel({ children }: { children: ReactNode }) {
  return <span className="text-inherit">{children}</span>
}

export function AddonPriceValue({ children }: { children: ReactNode }) {
  return <span className="text-[#F21D43]">{children}</span>
}
