import { NextRequest, NextResponse } from "next/server"
import { getAdminToken, verifySession } from "@/lib/auth"
import { purgeExpiredToolsMasteringFiles } from "@/lib/tools-mastering-cleanup"

/** Глобальная очистка просроченных WAV онлайн-мастеринга (диск + БД). */
export async function POST(request: NextRequest) {
  const token = getAdminToken(request)
  if (!verifySession(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const result = await purgeExpiredToolsMasteringFiles(undefined, true)
    const ok = result.failed === 0 && result.retrying === 0
    return NextResponse.json({ ok, ...result }, { status: ok ? 200 : 503 })
  } catch (error) {
    console.error("[admin/tools-mastering/purge-expired]", (error as NodeJS.ErrnoException)?.code)
    return NextResponse.json({ error: "Не удалось очистить просроченные файлы" }, { status: 500 })
  }
}
