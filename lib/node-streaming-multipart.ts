import { randomUUID } from "node:crypto"
import { createWriteStream } from "node:fs"
import { mkdir, open, unlink } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream as NodeReadableStream } from "node:stream/web"
import Busboy from "busboy"
import type { NextRequest } from "next/server"

export class MultipartRequestError extends Error {
  status: number

  constructor(message: string, status = 400) {
    super(message)
    this.name = "MultipartRequestError"
    this.status = status
  }
}

export type ParsedMultipartFile = {
  fieldName: string
  originalFilename: string
  mimeType: string
  size: number
  tempFilePath: string
}

/** Декодирует имя файла из multipart (UTF-8 в filename* или latin1→utf8). */
export function decodeMultipartFilename(raw: string): string {
  if (!raw) return ""
  const starMatch = raw.match(/(?:UTF-8''|utf-8'')(.*)$/i)
  if (starMatch?.[1]) {
    try {
      return decodeURIComponent(starMatch[1])
    } catch {
      // fall through
    }
  }
  try {
    const decoded = Buffer.from(raw, "latin1").toString("utf8")
    if (decoded.includes("\uFFFD")) return raw
    const hasCyrillic = /[\u0400-\u04FF]/.test(decoded)
    const rawHasMojibake = /[ÐÑ]/.test(raw)
    if (hasCyrillic || rawHasMojibake) return decoded
  } catch {
    // ignore
  }
  return raw
}

export type ParsedMultipartBody = {
  fields: Record<string, string[]>
  files: ParsedMultipartFile[]
  getField: (name: string) => string | undefined
  getFile: (name: string) => ParsedMultipartFile | undefined
  getFiles: (name: string) => ParsedMultipartFile[]
  cleanup: () => Promise<void>
}

type MultipartParseOptions = {
  uploadDir?: string
  /** Остановить разбор при ошибке записи и дождаться закрытия всех файлов. */
  strictFileWrites?: boolean
  maxFiles?: number
  maxFields?: number
  /** Общий размер тела, включая поля и разделители, даже без Content-Length. */
  maxBodySizeBytes?: number
  maxFileSizeBytes?: number
  maxFieldSizeBytes?: number
}

export async function parseMultipartRequestStream(
  request: NextRequest,
  options?: MultipartParseOptions
): Promise<ParsedMultipartBody> {
  const contentType = request.headers.get("content-type") ?? ""
  if (!contentType.includes("multipart/form-data")) {
    throw new MultipartRequestError("Ожидается multipart/form-data", 400)
  }
  if (!request.body) {
    throw new MultipartRequestError("Пустое тело запроса", 400)
  }

  const uploadDir = options?.uploadDir ?? path.join(os.tmpdir(), "parallax-multipart")
  await mkdir(uploadDir, { recursive: true })

  const fields: Record<string, string[]> = Object.create(null)
  const files: ParsedMultipartFile[] = []
  const tempFilePaths: string[] = []
  const fileWrites: Promise<void>[] = []

  const busboy = Busboy({
    headers: { "content-type": contentType },
    limits: {
      files: options?.maxFiles,
      fields: options?.maxFields,
      fileSize: options?.maxFileSizeBytes,
      fieldSize: options?.maxFieldSizeBytes,
    },
  })

  let firstError: MultipartRequestError | undefined
  let source: ReadableStream<Uint8Array> = request.body
  const maxBytes = options?.maxBodySizeBytes
  if (maxBytes !== undefined) {
    let received = 0
    source = source.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength
        if (received > maxBytes) {
          firstError ??= new MultipartRequestError("Превышен общий размер загрузки.", 413)
          throw firstError
        }
        controller.enqueue(chunk)
      },
    }))
  }
  const nodeBody = Readable.fromWeb(source as unknown as NodeReadableStream)
  function stop(error: MultipartRequestError) {
    if (firstError) return
    firstError = error
    // Не разрушать парсер внутри его синхронного разбора текущего фрагмента.
    queueMicrotask(() => {
      nodeBody.destroy(error)
      busboy.destroy(error)
    })
  }
  if (options?.strictFileWrites) {
    busboy.on("filesLimit", () => stop(new MultipartRequestError("Загружены лишние файлы", 413)))
    busboy.on("fieldsLimit", () => stop(new MultipartRequestError("Слишком много полей", 413)))
  }
  busboy.on("field", (name, value, info) => {
    if (options?.strictFileWrites && info.valueTruncated) {
      stop(new MultipartRequestError("Превышен размер текстового поля", 413))
      return
    }
    if (!fields[name]) fields[name] = []
    fields[name].push(value)
  })

  busboy.on("file", (fieldName, file, info) => {
    const tempFilePath = path.join(uploadDir, `${randomUUID()}.part`)
    tempFilePaths.push(tempFilePath)
    const target = createWriteStream(tempFilePath, { flags: "wx" })
    const item: ParsedMultipartFile = {
      fieldName,
      originalFilename: decodeMultipartFilename(info.filename ?? ""),
      mimeType: info.mimeType ?? "",
      size: 0,
      tempFilePath,
    }
    files.push(item)

    if (options?.strictFileWrites) {
      file.on("data", (chunk: Buffer) => { item.size += chunk.length })
      file.on("limit", () => stop(new MultipartRequestError("Превышен размер файла", 413)))
      file.on("error", () => stop(new MultipartRequestError("Загрузка файла прервана", 400)))
      target.on("error", () => stop(new MultipartRequestError("Не удалось сохранить файл", 500)))
      fileWrites.push(pipeline(file, target).catch(() => {
        stop(new MultipartRequestError("Загрузка файла прервана", 400))
      }))
      return
    }

    const writePromise = new Promise<void>((resolve, reject) => {
      let settled = false
      const fail = (err: Error) => {
        if (settled) return
        settled = true
        reject(err)
      }
      const ok = () => {
        if (settled) return
        settled = true
        resolve()
      }

      file.on("data", (chunk: Buffer) => {
        item.size += chunk.length
      })
      file.on("limit", () => {
        fail(new MultipartRequestError(`Файл поля "${fieldName}" превышает допустимый размер`, 413))
      })
      file.on("error", (err) => fail(err instanceof Error ? err : new Error(String(err))))
      target.on("error", (err) => fail(err instanceof Error ? err : new Error(String(err))))
      target.on("finish", ok)
      file.pipe(target)
    })

    fileWrites.push(writePromise)
  })

  try {
    await new Promise<void>((resolve, reject) => {
      nodeBody.on("error", (err) => reject(err instanceof Error ? err : new Error(String(err))))
      busboy.on("error", (err) => reject(err instanceof Error ? err : new Error(String(err))))
      busboy.on("finish", resolve)
      nodeBody.pipe(busboy)
    })
    await Promise.all(fileWrites)
    if (firstError) throw firstError
  } catch (error) {
    if (options?.strictFileWrites) {
      nodeBody.destroy()
      busboy.destroy()
      await Promise.allSettled(fileWrites)
    }
    await Promise.all(tempFilePaths.map((p) => unlink(p).catch(() => {})))
    if (firstError) throw firstError
    if (error instanceof MultipartRequestError) throw error
    throw new MultipartRequestError("Не удалось обработать multipart-данные", 400)
  }

  return {
    fields,
    files,
    getField(name: string) {
      return fields[name]?.[0]
    },
    getFile(name: string) {
      return files.find((file) => file.fieldName === name)
    },
    getFiles(name: string) {
      return files.filter((file) => file.fieldName === name)
    },
    async cleanup() {
      await Promise.all(tempFilePaths.map((p) => unlink(p).catch(() => {})))
    },
  }
}

export async function readFilePrefix(filePath: string, maxBytes: number): Promise<Buffer> {
  const handle = await open(filePath, "r")
  try {
    const buf = Buffer.alloc(maxBytes)
    const { bytesRead } = await handle.read(buf, 0, maxBytes, 0)
    return buf.subarray(0, bytesRead)
  } finally {
    await handle.close().catch(() => {})
  }
}
