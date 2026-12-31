"use client"

import { useI18n } from "@/lib/i18n-context"
import Link from "next/link"
import Image from "next/image"
import { PARALLAX_TELEGRAM_URL } from "@/lib/parallax-contacts"
import { ParallaxLogo } from "@/components/parallax-logo"
import homeStyles from "@/components/home/home-showcase.module.css"

// Custom Telegram icon SVG
const TelegramIcon = ({ size = 20 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M22 2L11 13" />
    <path d="M22 2l-7 20-4-9-9-4 20-7z" />
  </svg>
)

// VK (ВКонтакте) icon
const VkIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M15.684 0H8.316C1.592 0 0 1.592 0 8.316v7.368C0 22.408 1.592 24 8.316 24h7.368C22.408 24 24 22.408 24 15.684V8.316C24 1.592 22.391 0 15.684 0zm3.692 17.123h-1.744c-.66 0-.864-.525-2.05-1.727-1.033-1.01-1.49-1.135-1.744-1.135-.356 0-.458.102-.458.593v1.575c0 .424-.135.678-1.253.678-1.846 0-3.896-1.118-5.335-3.202C4.624 10.857 4.03 8.57 4.03 8.096c0-.254.102-.491.593-.491h1.744c.44 0 .61.203.78.678.847 2.462 2.253 4.624 2.836 4.624.22 0 .322-.102.322-.66V9.721c-.068-1.186-.695-1.287-.695-1.71 0-.203.17-.407.44-.407h2.744c.373 0 .508.203.508.643v3.473c0 .372.17.508.271.508.22 0 .407-.136.813-.542 1.254-1.406 2.154-3.574 2.154-3.574.119-.254.322-.491.763-.491h1.744c.525 0 .644.27.525.643-.22 1.017-2.354 4.031-2.354 4.031-.203.339-.271.508 0 .847.203.271.847 1.017 1.287 1.677.847 1.186 1.49 2.186 1.662 2.677.17.491-.085.744-.576.744z" />
  </svg>
)

export function Footer({ compact = false }: { compact?: boolean }) {
  const { t, locale } = useI18n()

  if (compact) {
    const navigation = [
      ["/distribution", t.header.distribution],
      ["/promotion", t.header.promotion],
      ["/features", locale === "ru" ? "Инструменты" : "Tools"],
      ["/pricing", t.header.pricing],
      ["/cases", t.header.cases],
      ["/blog", t.header.blog],
    ]
    const documents = [
      ["/privacy", t.footer.privacyPolicy],
      ["/cookies", t.footer.cookiePolicy],
      ["/terms", t.footer.termsOfService],
      ["/offer", t.footer.publicOffer],
      ["/personal-data-consent", t.footer.personalDataConsent],
    ]

    return (
      <footer id="contact" className={homeStyles.footer}>
        <div className={homeStyles.width}>
          <div className={homeStyles.footerTop}>
            <Link href="/" aria-label="Parallax Music"><ParallaxLogo alt="" className="h-7" /></Link>
            <nav aria-label={t.footer.services}>
              {navigation.map(([href, label]) => <Link key={href} href={href} prefetch={false}>{label}</Link>)}
            </nav>
          </div>
          <div className={homeStyles.footerBottom}>
            <p>{t.footer.copyright}</p>
            <nav aria-label={t.footer.documents}>
              {documents.map(([href, label]) => <Link key={href} href={href} prefetch={false}>{label}</Link>)}
            </nav>
          </div>
          <div id="follow-us" className={homeStyles.footerContacts}>
            <span><Image src="/rkn-logo.png" alt="" width={18} height={18} />Реестр Роскомнадзора</span>
            <a href={PARALLAX_TELEGRAM_URL} target="_blank" rel="noopener noreferrer" aria-label="Telegram"><TelegramIcon size={16} /></a>
            <a href="https://vk.com/parallaxmusic_releaseteam" target="_blank" rel="noopener noreferrer" aria-label="VK"><VkIcon size={16} /></a>
            <a href="mailto:parallaxmusiclabel@gmail.com">parallaxmusiclabel@gmail.com</a>
          </div>
        </div>
      </footer>
    )
  }

  return (
    <footer id="contact" className="bg-background border-t border-border py-12 scroll-mt-20">
      <div className="container mx-auto px-4">
        <div className="mb-8 grid gap-8 md:grid-cols-2 lg:grid-cols-5">
          <div>
            <ParallaxLogo className="mb-4" />
            <p className="text-sm text-muted-foreground">{t.footer.tagline}</p>
          </div>

          <div>
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider">{t.footer.services}</h3>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <Link href="/distribution" prefetch={false} className="transition-colors hover:text-primary">
                  {t.header.distribution}
                </Link>
              </li>
              <li>
                <Link href="/features" prefetch={false} className="transition-colors hover:text-primary">
                  {t.header.features}
                </Link>
              </li>
              <li>
                <Link href="/promotion" prefetch={false} className="transition-colors hover:text-primary">
                  {t.header.promotion}
                </Link>
              </li>
              <li>
                <Link href="/pricing" prefetch={false} className="transition-colors hover:text-primary">
                  {t.header.pricing}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider">{t.footer.company}</h3>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <Link href="/cases" prefetch={false} className="transition-colors hover:text-primary">
                  {t.header.cases}
                </Link>
              </li>
              <li>
                <Link href="/blog" prefetch={false} className="transition-colors hover:text-primary">
                  {t.header.blog}
                </Link>
              </li>
              <li>
                <a
                  href={PARALLAX_TELEGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="transition-colors hover:text-primary"
                >
                  {t.header.contact}
                </a>
              </li>
              <li>
                <Link href="/#follow-us" className="transition-colors hover:text-primary">
                  {t.footer.followUs}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider">{t.footer.documents}</h3>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <Link href="/privacy" prefetch={false} className="transition-colors hover:text-primary">
                  {t.footer.privacyPolicy}
                </Link>
              </li>
              <li>
                <Link href="/cookies" prefetch={false} className="transition-colors hover:text-primary">
                  {t.footer.cookiePolicy}
                </Link>
              </li>
              <li>
                <Link href="/terms" prefetch={false} className="transition-colors hover:text-primary">
                  {t.footer.termsOfService}
                </Link>
              </li>
              <li>
                <Link href="/offer" prefetch={false} className="transition-colors hover:text-primary">
                  {t.footer.publicOffer}
                </Link>
              </li>
              <li>
                <Link
                  href="/personal-data-consent"
                  prefetch={false}
                  className="transition-colors hover:text-primary"
                >
                  {t.footer.personalDataConsent}
                </Link>
              </li>
            </ul>
          </div>

          <div id="follow-us">
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider">{t.footer.followUs}</h3>
            <div className="flex gap-4">
              <a
                href="https://t.me/parallaxmusic_rt"
                target="_blank"
                rel="noopener noreferrer"
                className="text-muted-foreground transition-colors hover:text-primary"
                aria-label="Telegram"
              >
                <TelegramIcon size={20} />
              </a>
              <a
                href="https://vk.com/parallaxmusic_releaseteam"
                target="_blank"
                rel="noopener noreferrer"
                className="text-muted-foreground transition-colors hover:text-primary"
                aria-label="VK"
              >
                <VkIcon size={20} />
              </a>
            </div>
            <a
              href="mailto:parallaxmusiclabel@gmail.com"
              className="mt-3 inline-block text-sm text-muted-foreground transition-colors hover:text-primary"
            >
              parallaxmusiclabel@gmail.com
            </a>
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 border-t border-border pt-8 md:items-start">
          <p className="text-center text-sm leading-none text-muted-foreground md:text-left">
            {t.footer.copyright}
          </p>
          <div className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <Image src="/rkn-logo.png" alt="Логотип Роскомнадзора" width={20} height={20} />
            <span>Реестр Роскомнадзора</span>
          </div>
        </div>
      </div>
    </footer>
  )
}
