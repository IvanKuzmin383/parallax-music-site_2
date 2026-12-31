import { open } from "node:fs/promises"
import { Readable } from "node:stream"
import type { NextRequest } from "next/server"
import { JobError, downloadPath } from "../../../../../../lib/visualizer-jobs"
import { jobResponse, type JobParams } from "../../response"

export const runtime = "nodejs"

export async function GET(request: NextRequest, { params }: JobParams) {
  const { id } = await params
  return jobResponse(request, async owner => {
    const file = await downloadPath(owner, id)
    const handle = await open(file, "r").catch(() => null)
    if (!handle) throw new JobError(410, "Видео больше недоступно. Запустите экспорт ещё раз.")
    try {
      const { size } = await handle.stat()
      const stream = Readable.toWeb(handle.createReadStream()) as ReadableStream
      return new Response(stream, {
        headers: {
          "Content-Type": "video/mp4",
          "Content-Length": String(size),
          "Content-Disposition": 'attachment; filename="Parallax-Visualizer.mp4"',
        },
      })
    } catch (error) {
      await handle.close()
      throw error
    }
  })
}
