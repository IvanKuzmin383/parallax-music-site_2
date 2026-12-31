import { NextRequest, NextResponse } from "next/server"
import {
  renderSmartlinkOgCover,
  SMARTLINK_COVER_CACHE_CONTROL,
} from "@/lib/smartlink-cover"
import { SMARTLINK_SLUG_REGEX } from "@/lib/smartlink"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params

  if (!SMARTLINK_SLUG_REGEX.test(slug)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const image = await renderSmartlinkOgCover(slug)
  if (!image) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  return new NextResponse(new Uint8Array(image.buffer), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(image.buffer.byteLength),
      "Cache-Control": image.placeholder ? "no-store" : SMARTLINK_COVER_CACHE_CONTROL,
      ...(image.placeholder ? { "X-Smartlink-Artwork": "placeholder" } : {}),
    },
  })
}
