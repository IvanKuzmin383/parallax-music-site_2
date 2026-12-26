// ZIP32 для локального обмена дорожками. Записи открываются по одной, пути не извлекаются на диск.
export const maxZipBytes = 1024 ** 3
const maxEntries = 1024
const localSignature = 0x04034b50
const directorySignature = 0x02014b50
const endSignature = 0x06054b50
const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0)
  return value
})

export function crc32(bytes: Uint8Array, previous = 0) {
  let sum = ~previous
  for (let i = 0; i < bytes.length; i++) sum = table[(sum ^ bytes[i]) & 255] ^ (sum >>> 8)
  return ~sum >>> 0
}

export type ZipEntry = {
  name: string
  size: number
  read: (signal: AbortSignal) => Promise<Blob>
}

function damaged(): never {
  throw new Error("Повреждён ZIP. Проверьте архив или выберите аудиофайлы отдельно.")
}

function unzipStream(blob: Blob) {
  try {
    return blob.stream().pipeThrough(new DecompressionStream("deflate-raw"))
  } catch {
    throw new Error("Браузер не поддерживает распаковку. Выберите аудиофайлы отдельно.")
  }
}

async function unpack(data: Blob, deflate: boolean, size: number, checksum: number, signal: AbortSignal) {
  const reader = (deflate ? unzipStream(data) : data.stream()).getReader()
  const parts: BlobPart[] = []
  let length = 0
  let sum = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > size) damaged()
      sum = crc32(value, sum)
      if (deflate) parts.push(value)
    }
  } catch {
    await reader.cancel().catch(() => undefined)
    signal.throwIfAborted()
    damaged()
  } finally {
    reader.releaseLock()
  }
  if (length !== size || sum !== checksum) damaged()
  return deflate ? new Blob(parts) : data
}

function filename(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder("ibm866").decode(bytes)
  }
}

export async function readZip(file: Blob, maxEntryBytes: number, signal: AbortSignal): Promise<ZipEntry[]> {
  signal.throwIfAborted()
  if (file.size > maxZipBytes) throw new Error("Выберите архив до 1 ГиБ.")
  // Минимальная длина EOCD и до 65535 байт комментария.
  const tail = new DataView(await file.slice(-65557).arrayBuffer())
  let end = tail.byteLength - 22
  while (end >= 0 && (tail.getUint32(end, true) !== endSignature ||
    end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)) end--
  if (end < 0) damaged()
  const count = tail.getUint16(end + 10, true)
  const length = tail.getUint32(end + 12, true)
  const offset = tail.getUint32(end + 16, true)
  if (tail.getUint32(end + 4, true) || tail.getUint16(end + 8, true) !== count ||
    count > maxEntries || length > 2 * 1024 ** 2 || offset === 0xffffffff) {
    throw new Error("Нужен обычный ZIP без разбиения на части, до 1024 записей.")
  }
  if (offset + length > file.size - tail.byteLength + end) damaged()
  const index = new DataView(await file.slice(offset, offset + length).arrayBuffer())
  const entries: ZipEntry[] = []
  let pos = 0
  for (let i = 0; i < count; i++) {
    signal.throwIfAborted()
    if (pos + 46 > length || index.getUint32(pos, true) !== directorySignature) damaged()
    const flags = index.getUint16(pos + 8, true)
    const method = index.getUint16(pos + 10, true)
    const checksum = index.getUint32(pos + 16, true)
    const packed = index.getUint32(pos + 20, true)
    const size = index.getUint32(pos + 24, true)
    const nameSize = index.getUint16(pos + 28, true)
    const local = index.getUint32(pos + 42, true)
    const next = pos + 46 + nameSize + index.getUint16(pos + 30, true) + index.getUint16(pos + 32, true)
    if (next > length || index.getUint16(pos + 34, true) !== 0) damaged()
    const name = filename(new Uint8Array(index.buffer, pos + 46, nameSize))
    pos = next
    if (/(^|[\\/])(__MACOSX[\\/]|\.)|[\\/]$/.test(name)) continue
    entries.push({
      name, size,
      async read(signal) {
        signal.throwIfAborted()
        if (flags & 1) throw new Error("Распакуйте архив с паролем перед загрузкой.")
        if (method !== 0 && method !== 8) throw new Error("Выберите архив ZIP с методом Deflate или без сжатия.")
        if (size > maxEntryBytes || packed > maxEntryBytes) throw new Error("Слишком большой файл внутри архива.")
        if (local + 30 + packed > offset || (!method && packed !== size)) damaged()
        const header = new DataView(await file.slice(local, local + 30).arrayBuffer())
        if (header.getUint32(0, true) !== localSignature || header.getUint16(6, true) !== flags ||
          header.getUint16(8, true) !== method || header.getUint16(26, true) !== nameSize) damaged()
        const start = local + 30 + nameSize + header.getUint16(28, true)
        if (start + packed > offset) damaged()
        return unpack(file.slice(start, start + packed), method === 8, size, checksum, signal)
      },
    })
  }
  return entries
}

// WAV сохраняются без повторного сжатия. Браузер может использовать готовые Blob без копии всего микса.
export function writeZip(entries: { name: string; data: Blob; checksum: number }[]) {
  const bodies: BlobPart[] = []
  const headers: BlobPart[] = []
  const encoder = new TextEncoder()
  let offset = 0
  let indexSize = 0
  for (const entry of entries) {
    const name = encoder.encode(entry.name)
    if (!name.length || name.length > 255 || /[\\/\0]/.test(entry.name)) throw new Error("Недопустимое имя файла.")
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, localSignature, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true) // Имя в UTF-8.
    local.setUint16(12, 33, true) // Начало диапазона даты DOS.
    local.setUint32(14, entry.checksum, true)
    local.setUint32(18, entry.data.size, true)
    local.setUint32(22, entry.data.size, true)
    local.setUint16(26, name.length, true)
    const central = new DataView(new ArrayBuffer(46))
    central.setUint32(0, directorySignature, true)
    central.setUint16(4, 20, true)
    new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4), 6)
    central.setUint32(42, offset, true)
    bodies.push(local.buffer, name, entry.data)
    headers.push(central.buffer, name)
    offset += local.byteLength + name.length + entry.data.size
    indexSize += central.byteLength + name.length
  }
  if (entries.length > maxEntries || offset + indexSize + 22 > maxZipBytes) {
    throw new Error("ZIP превышает лимит. Выгружайте дорожки группами через Solo.")
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, endSignature, true)
  end.setUint16(8, entries.length, true)
  end.setUint16(10, entries.length, true)
  end.setUint32(12, indexSize, true)
  end.setUint32(16, offset, true)
  return new Blob([...bodies, ...headers, end.buffer], { type: "application/zip" })
}
