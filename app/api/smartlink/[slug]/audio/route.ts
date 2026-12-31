import { NextRequest, NextResponse } from "next/server"
import { publishedPreview, previewResponse } from "@/lib/smartlink-preview-audio"
import { getPublicSmartlink } from "@/lib/smartlink"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params
  const pub = await getPublicSmartlink(slug)
  const file = await publishedPreview(pub?.preview ?? null)
  if (file) {
    try {
      return await previewResponse(file, request)
    } catch {
      // Файл мог исчезнуть между проверкой и запросом диапазона.
    }
  }
  return NextResponse.json({ error: "Not found" }, { status: 404 })
}
