import { renderSmartlinkOgCover, SMARTLINK_COVER_CACHE_CONTROL } from "@/lib/smartlink-cover"

export const runtime = "nodejs"
export const alt = "Обложка релиза"
export const size = { width: 1200, height: 1200 }
export const contentType = "image/jpeg"

interface Props {
  params: Promise<{ slug: string }>
}

export default async function Image({ params }: Props) {
  const { slug } = await params
  const image = await renderSmartlinkOgCover(slug)
  if (!image) {
    return new Response(null, { status: 404 })
  }

  return new Response(new Uint8Array(image.buffer), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(image.buffer.byteLength),
      "Cache-Control": image.placeholder ? "no-store" : SMARTLINK_COVER_CACHE_CONTROL,
      ...(image.placeholder ? { "X-Smartlink-Artwork": "placeholder" } : {}),
    },
  })
}
