import { NextRequest, NextResponse } from "next/server"
import { createReadStream } from "node:fs"
import { Readable } from "node:stream"
import { locateBlogCover } from "@/lib/blog-covers"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params
  try {
    const image = await locateBlogCover(name)
    if (!image) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const stream = createReadStream(image.file)
    const body = Readable.toWeb(stream) as ReadableStream

    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": image.contentType,
        "Content-Length": String(image.size),
        "Cache-Control": image.archived ? "public, max-age=300" : "public, max-age=31536000, immutable",
      },
    })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }
    console.error("[blog-covers] serve error:", error)
    return NextResponse.json({ error: "Failed to read cover" }, { status: 500 })
  }
}
