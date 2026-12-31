// Store JPEG bytes as-is. The editor only supplies short ASCII names and small files.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let k = 0; k < 8; k++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})

export async function photoZip(files: { name: string; blob: Blob }[]) {
  const local: BlobPart[] = [], directory: BlobPart[] = []
  let offset = 0, size = 0
  for (const file of files) {
    const name = new TextEncoder().encode(file.name)
    const data = new Uint8Array(await file.blob.arrayBuffer())
    let crc = -1
    for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]
    const header = new DataView(new ArrayBuffer(30))
    header.setUint32(0, 0x04034b50, true)
    header.setUint16(4, 20, true)
    header.setUint16(12, 33, true) // 1980-01-01
    header.setUint32(14, ~crc, true)
    header.setUint32(18, data.length, true)
    header.setUint32(22, data.length, true)
    header.setUint16(26, name.length, true)
    local.push(header.buffer, name, file.blob)

    const entry = new DataView(new ArrayBuffer(46))
    entry.setUint32(0, 0x02014b50, true)
    entry.setUint16(4, 20, true)
    new Uint8Array(entry.buffer).set(new Uint8Array(header.buffer, 4), 6)
    entry.setUint32(42, offset, true)
    directory.push(entry.buffer, name)
    offset += 30 + name.length + data.length
    size += 46 + name.length
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, size, true)
  end.setUint32(16, offset, true)
  return new Blob([...local, ...directory, end.buffer], { type: "application/zip" })
}
