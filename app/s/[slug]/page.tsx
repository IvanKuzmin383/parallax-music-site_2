import { notFound } from "next/navigation"
import { SmartlinkLanding } from "@/components/smartlink/smartlink-landing"
import { SmartlinkPixelsRuntime } from "@/components/smartlink/smartlink-pixels-runtime"
import { SmartlinkTrackRoot } from "@/components/smartlink/smartlink-track-root"
import { getPublicSmartlink, smartlinkOgImagePath } from "@/lib/smartlink"
import { getSiteOrigin } from "@/lib/smartlink-public-origin"
import { getOrderedSmartlinkLinks } from "@/lib/smartlink-theme"
import { publishedPreview } from "@/lib/smartlink-preview-audio"

interface SmartlinkPageProps {
  params: Promise<{ slug: string }>
}

export default async function SmartlinkPage({ params }: SmartlinkPageProps) {
  const { slug } = await params
  const pub = await getPublicSmartlink(slug)
  if (!pub) notFound()

  const coverUrl = smartlinkOgImagePath(slug)
  const linksList = getOrderedSmartlinkLinks(pub.platformLinks, pub.theme)

  const previewAudioSrc = (await publishedPreview(pub.preview))
    ? `/api/smartlink/${encodeURIComponent(slug)}/audio?v=2`
    : null

  const brandParams = new URLSearchParams({
    utm_source: "smartlink",
    utm_medium: "brand",
    utm_campaign: pub.slug,
  })
  const brandHref = `${getSiteOrigin()}/?${brandParams.toString()}`

  return (
    <SmartlinkTrackRoot slug={pub.slug}>
      <SmartlinkPixelsRuntime pixels={pub.theme.pixels} />
      <SmartlinkLanding
        title={pub.title}
        artist={pub.artistName}
        coverUrl={coverUrl}
        links={linksList}
        theme={pub.theme}
        previewAudioSrc={previewAudioSrc}
        brandHref={brandHref}
      />
    </SmartlinkTrackRoot>
  )
}
