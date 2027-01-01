import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAdminToken, verifySession } from "@/lib/auth"
import { assignDmbCatalog, readDmbSingles } from "@/lib/dmb-singles"

const headers = { "Cache-Control": "private, no-store" }
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers })
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const assignment = z.object({
  id, revision: z.string().regex(/^[0-9a-f]{64}$/),
  catalogNumber: z.string().regex(/^PRLXM[0-9]{6,12}$/),
}).strict()

export async function GET(request: NextRequest) {
  if (!verifySession(getAdminToken(request))) return error("Unauthorized", 401)
  const trackId = request.nextUrl.searchParams.get("id")
  const offset = Number(request.nextUrl.searchParams.get("offset") ?? 0)
  if ((trackId !== null && !id.safeParse(trackId).success) || !Number.isSafeInteger(offset) || offset < 0) {
    return error("Некорректный запрос", 400)
  }
  const result = await readDmbSingles(trackId, offset)
  return result ? NextResponse.json(result, { headers }) : error("Сингл не найден среди релизов на модерации", 404)
}

export async function PATCH(request: NextRequest) {
  if (!verifySession(getAdminToken(request))) return error("Unauthorized", 401)
  const parsed = assignment.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return error("Проверьте артикул, идентификатор и версию сингла", 400)
  const result = await assignDmbCatalog(parsed.data)
  return result
    ? NextResponse.json(result, { headers })
    : error("Сингл изменился, ушёл с модерации или артикул уже занят. Проверьте данные", 409)
}
