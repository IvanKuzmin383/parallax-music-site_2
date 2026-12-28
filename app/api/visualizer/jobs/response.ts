import { randomBytes } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"
import { JobError } from "../../../../lib/visualizer-jobs"
import { MultipartRequestError } from "../../../../lib/node-streaming-multipart"

export type JobParams = { params: Promise<{ id: string }> }

const cookie = "pm_visualizer"
export async function jobResponse(request: NextRequest, action: (owner: string) => Promise<Response>) {
  const saved = request.cookies.get(cookie)?.value
  const existing = saved && /^[a-f0-9]{64}$/.test(saved) ? saved : undefined
  const owner = existing || randomBytes(32).toString("hex")
  let response: Response
  try {
    const site = request.headers.get("sec-fetch-site")
    if (site && site !== "same-origin" && site !== "none") {
      throw new JobError(403, "Откройте визуализатор на сайте Parallax Music.")
    }
    response = await action(owner)
    // Загрузка из давно открытой вкладки может закончиться перед истечением cookie.
    if ((!existing || request.method === "POST") && response instanceof NextResponse) {
      response.cookies.set(cookie, owner, {
        httpOnly: true, sameSite: "strict", path: "/api/visualizer/jobs",
        secure: request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https",
        maxAge: 24 * 3600,
      })
    }
  } catch (error) {
    const known = error instanceof JobError || error instanceof MultipartRequestError
    const status = known ? error.status : 503
    const message = known ? error.message : "Не удалось выполнить запрос экспорта. Попробуйте позже."
    if (!known) console.error("[visualizer] request failed", (error as NodeJS.ErrnoException)?.code ?? "unknown")
    response = NextResponse.json({ error: message }, { status })
    if (status === 429 || status === 503) response.headers.set("Retry-After", "30")
  }
  response.headers.set("Cache-Control", "private, no-store")
  response.headers.set("X-Content-Type-Options", "nosniff")
  return response
}
