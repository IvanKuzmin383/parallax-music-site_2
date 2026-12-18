import Image from "next/image"
import {
  PARALLAX_LOGO_DARK_SRC,
  PARALLAX_LOGO_LIGHT_SRC,
  PARALLAX_MARK_SRC,
} from "@/lib/parallax-brand"
import { cn } from "@/lib/utils"

export function ParallaxLogo({
  className,
  alt = "Parallax Music",
  onDarkBackground = false,
}: {
  className?: string
  alt?: string
  onDarkBackground?: boolean
}) {
  const imageClassName = "h-full w-auto max-w-full object-contain object-left"

  return (
    <span className={cn("block h-8 min-w-0", className)}>
      <Image
        src={PARALLAX_LOGO_LIGHT_SRC}
        alt={alt}
        width={1600}
        height={323}
        unoptimized
        className={cn(imageClassName, !onDarkBackground && "[[data-cabinet-theme=light]_&]:hidden")}
      />
      {onDarkBackground ? null : (
        <Image
          src={PARALLAX_LOGO_DARK_SRC}
          alt={alt}
          width={1600}
          height={323}
          unoptimized
          className={cn(imageClassName, "hidden [[data-cabinet-theme=light]_&]:block")}
        />
      )}
    </span>
  )
}

export function ParallaxMark({ className }: { className?: string }) {
  return (
    <Image
      src={PARALLAX_MARK_SRC}
      alt=""
      width={32}
      height={32}
      unoptimized
      className={cn("size-8 shrink-0", className)}
    />
  )
}
