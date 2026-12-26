import { NextResponse } from "next/server"
import { enabledCatalogs, searchArtists } from "@/lib/public-tools/artist-catalogs"
import { nameVariants } from "@/lib/public-tools/artist-names"
import { createArtistSearch } from "@/lib/public-tools/artist-search"

export const runtime = "nodejs"
const engine = createArtistSearch(searchArtists)
const maxBytes = 4096

function reply(data: unknown, status = 200) {
  const headers = new Headers({ "Cache-Control": "private, no-store" })
  if (status === 429) headers.set("Retry-After", "60")
  return NextResponse.json(data, { status, headers })
}

async function parseBody(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) return null
  let size = 0, text = ""
  const decoder = new TextDecoder("utf-8", { fatal: true })
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) {
        await reader.cancel()
        return null
      }
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode()) as Record<string, unknown> | null
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return reply({ error: "forbidden" }, 403)
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return reply({ error: "json_required" }, 415)
  }
  if (Number(request.headers.get("content-length")) > maxBytes) return reply({ error: "too_large" }, 413)
  const ip = request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local"
  if (!engine.allow(ip.slice(0, 64))) return reply({ error: "limited" }, 429)

  const body = await parseBody(request)
  if (!body || typeof body.name !== "string" ||
    (body.alternative !== undefined && typeof body.alternative !== "string")) {
    return reply({ error: "invalid_input" }, 400)
  }
  const terms = nameVariants(body.name, body.alternative)
  if (!terms.length) return reply({ error: "invalid_input" }, 400)
  const catalog = enabledCatalogs().find((item) => item === body.catalog)
  if (!catalog) return reply({ error: "manual_only" }, 403)

  const result = await engine.check(catalog, terms)
  if (!result.checked) return result.limited ? reply({ error: "limited" }, 429) : reply({ error: "unavailable" }, 503)
  return reply(result)
}
