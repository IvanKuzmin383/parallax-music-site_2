import type React from "react"
import type { Metadata, Viewport } from "next"
import { headers } from "next/headers"
import { StageMetrikaVisit } from "@/components/stage-metrika-visit"
import { stageDeliveryConfig } from "@/lib/stage-conversion-visit"
import Script from "next/script"
import { Toaster as SonnerToaster } from "@/components/ui/sonner"
import { ScrollToTop } from "@/components/scroll-to-top"
import { I18nProvider } from "@/lib/i18n-context"
import { SiteShell } from "@/components/site-shell"
import { fontClassNames } from "@/lib/fonts"
import { getHeroBackgroundOgUrl } from "@/lib/hero-background"
import { isSmartlinkPublicHost } from "@/lib/smartlink-public-origin"
import { PARALLAX_BRAND_VERSION, PARALLAX_MARK_SRC } from "@/lib/parallax-brand"
import "./globals.css"

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://parallaxmusic.ru"
const heroOgImage = getHeroBackgroundOgUrl(siteUrl)

export const metadata: Metadata = {
  title: {
    default: "Дистрибуция и продвижение музыки | Parallax Music",
    template: "%s | Parallax Music",
  },
  description:
    "Дистрибуция музыки, продвижение релизов и инструменты для артистов и лейблов в Parallax Music.",
  authors: [{ name: "Parallax Music" }],
  creator: "Parallax Music",
  publisher: "Parallax Music",
  metadataBase: new URL(siteUrl),
  openGraph: {
    type: "website",
    locale: "ru_RU",
    siteName: "Parallax Music",
    images: [{ url: heroOgImage, alt: "Parallax Music" }],
  },
  twitter: {
    card: "summary_large_image",
    images: [heroOgImage],
    creator: "@parallaxmusic",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  icons: {
    icon: [
      { url: `/favicon.ico?v=${PARALLAX_BRAND_VERSION}`, type: "image/x-icon" },
      { url: PARALLAX_MARK_SRC, type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: `/apple-icon.png?v=${PARALLAX_BRAND_VERSION}`, type: "image/png", sizes: "512x512" }],
  },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const yandexMetrikaId = process.env.NEXT_PUBLIC_YANDEX_METRIKA_ID
  const isValidId = yandexMetrikaId && /^\d+$/.test(String(yandexMetrikaId).trim())
  const metrikaId = isValidId ? String(yandexMetrikaId).trim() : null
  const scriptUrl = metrikaId ? `https://mc.yandex.ru/metrika/tag.js?id=${metrikaId}` : null
  const topMailRuCounterId = "3752795"

  const headerList = await headers()
  const showCounters = headerList.get("x-parallax-admin-page") !== "1"
  const host = headerList.get("x-forwarded-host") || headerList.get("host")
  const bareShell = isSmartlinkPublicHost(host)
  const stageCounter = stageDeliveryConfig()?.counter

  return (
    <html lang="ru" className={fontClassNames}>
      {showCounters && (
        <head>
          <link rel="preconnect" href="https://top-fwz1.mail.ru" crossOrigin="anonymous" />
          <link rel="dns-prefetch" href="https://top-fwz1.mail.ru" />
        </head>
      )}
      <body className="font-sans antialiased">
        <I18nProvider>
          {showCounters && metrikaId && scriptUrl && (
            <>
              <Script
                id="yandex-metrika-queue"
                strategy="beforeInteractive"
                dangerouslySetInnerHTML={{
                  __html: `
                    (function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};
                    m[i].l=1*new Date();})(window, document, "script", "${scriptUrl}", "ym");
                    ym(${metrikaId}, "init", {
                      clickmap: true,
                      trackLinks: true,
                      accurateTrackBounce: true,
                      webvisor: true,
                    });
                  `,
                }}
              />
              <Script id="yandex-metrika-loader" src={scriptUrl} strategy="lazyOnload" />
              {stageCounter && !bareShell && <StageMetrikaVisit counterId={stageCounter} />}
            </>
          )}
          {showCounters && <Script
            id="top-mail-ru-counter"
            strategy="lazyOnload"
            dangerouslySetInnerHTML={{
              __html: `
              var _tmr = window._tmr || (window._tmr = []);
              _tmr.push({id: "${topMailRuCounterId}", type: "pageView", start: (new Date()).getTime()});
              (function (d, w, id) {
                if (d.getElementById(id)) return;
                var ts = d.createElement("script"); ts.type = "text/javascript"; ts.async = true; ts.id = id;
                ts.src = "https://top-fwz1.mail.ru/js/code.js";
                var f = function () {var s = d.getElementsByTagName("script")[0]; s.parentNode.insertBefore(ts, s);};
                if (w.opera == "[object Opera]") { d.addEventListener("DOMContentLoaded", f, false); } else { f(); }
              })(document, window, "tmr-code");
            `,
            }}
          />}
          <SiteShell bareShell={bareShell}>{children}</SiteShell>
          <ScrollToTop />
          <SonnerToaster />
          {showCounters && metrikaId && (
            <noscript>
              <div>
                <img
                  src={`https://mc.yandex.ru/watch/${metrikaId}`}
                  style={{ position: "absolute", left: "-9999px" }}
                  alt=""
                />
              </div>
            </noscript>
          )}
          {showCounters && <noscript>
            <div>
              <img
                src={`https://top-fwz1.mail.ru/counter?id=${topMailRuCounterId};js=na`}
                style={{ position: "absolute", left: "-9999px" }}
                alt="Top.Mail.Ru"
              />
            </div>
          </noscript>}
        </I18nProvider>
      </body>
    </html>
  )
}
