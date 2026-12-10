"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type CabinetServiceBackButtonProps = {
  href: string
  label: string
  className?: string
}

/** Полностью кликабельная кнопка "Назад к ..." (стрелка + текст). */
export function CabinetServiceBackButton({
  href,
  label,
  className,
}: CabinetServiceBackButtonProps) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn("-ml-2 h-11 gap-1.5 px-2.5 text-muted-foreground hover:text-foreground", className)}
      asChild
    >
      <Link href={href}>
        <ArrowLeft className="h-4 w-4 shrink-0" />
        {label}
      </Link>
    </Button>
  )
}
