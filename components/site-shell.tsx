"use client"

import { Suspense } from "react"
import { usePathname } from "next/navigation"
import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { CookieConsentBanner } from "@/components/cookie-consent"
import { ReferralCapture } from "@/components/referral-capture"
import home from "@/components/home/home-showcase.module.css"
import styles from "@/components/marketing/public-site.module.css"
import { serviceIcons } from "@/lib/marketing/service-icons"
import { SiteAtmosphere } from "@/components/site-atmosphere"

type SiteShellProps = {
  children: React.ReactNode
  /** Short-домен prllx.link - без шапки/подвала основного сайта. */
  bareShell?: boolean
}

/** На смартлинках, кабинете, админке и странице техработ шапка/подвал публичного сайта не показываются. */
export function SiteShell({ children, bareShell = false }: SiteShellProps) {
  const pathname = usePathname()
  const isSmartlink = pathname?.startsWith("/s/")
  const isPrllxLanding = pathname === "/prllx" || pathname?.startsWith("/prllx/")
  const isCabinet = pathname?.startsWith("/cabinet")
  const isMaintenance = pathname === "/maintenance"
  const isAdmin =
    pathname?.startsWith("/admin26081993") ||
    pathname === "/admin" ||
    pathname?.startsWith("/admin/")

  const section = pathname?.split("/")[1] ?? ""
  const legal = ["terms", "offer", "privacy", "personal-data-consent", "cookies", "legal-archive"].includes(section)
  const marketing = legal || pathname === "/partners/api" || ["distribution", "pricing", "features", "promotion", "cases", "blog", "tools", "stihi"].includes(section)
  const icon = serviceIcons[pathname ?? ""]

  const referral = (
    <Suspense fallback={null}>
      <ReferralCapture />
    </Suspense>
  )

  if (bareShell || isSmartlink || isPrllxLanding || isAdmin || isMaintenance) {
    return (
      <>
        {referral}
        {children}
      </>
    )
  }

  if (isCabinet) {
    return (
      <>
        {referral}
        <div className="relative z-10">{children}</div>
        <CookieConsentBanner />
      </>
    )
  }

  return (
    <>
      {referral}
      {!marketing && <SiteAtmosphere />}
      <div
        className={marketing ? "relative z-10 " + home.page + " " + styles.site : "relative z-10"}
        data-section={section}
        data-legal={legal ? "" : undefined}
        data-service={marketing ? pathname?.split("/")[2] : undefined}
        style={icon ? { "--service-icon": "url(/marketing/home-icons/" + icon + ".webp)" } as React.CSSProperties : undefined}
        data-illustrated={icon ? "" : undefined}
      >
        <Header />
        {children}
        <Footer compact={marketing || pathname === "/"} />
      </div>
      <CookieConsentBanner />
    </>
  )
}
