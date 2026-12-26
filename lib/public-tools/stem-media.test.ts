import assert from "node:assert/strict"
import test from "node:test"
import { deflateRawSync } from "node:zlib"
import { parseWavFmtChunk } from "../wav-parse-stereo"
import { exportMix, floatWav, importStems } from "./stem-media"
import { crc32, readZip, writeZip } from "./stem-zip"

const signal = new AbortController().signal
const bytes = new TextEncoder().encode("123456789")

test("Стем в ZIP сохраняет стерео float32 без среза пиков и имя в UTF-8", async () => {
  const channels = [new Float32Array([1.5, 0]), new Float32Array([0.5, -2])]
  const audio = { sampleRate: 44100, length: 2, getChannelData: (i: number) => channels[i] } as AudioBuffer
  const wave = await floatWav(audio, signal)
  const archive = writeZip([{ name: "01 Струны.wav", ...wave }])
  const entries = await readZip(archive, 1024, signal)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].name, "01 Струны.wav")
  const data = await (await entries[0].read(signal)).arrayBuffer()
  assert.deepEqual(parseWavFmtChunk(new Uint8Array(data)), {
    sampleRate: 44100, numChannels: 2, audioFormat: 3, bitsPerSample: 32,
  })
  const view = new DataView(data)
  assert.equal(view.getUint32(4, true), data.byteLength - 8)
  assert.equal(view.getUint32(46, true), 2)
  assert.equal(view.getUint32(54, true), 16)
  assert.deepEqual([58, 62, 66, 70].map((pos) => view.getFloat32(pos, true)), [1.5, 0.5, 0, -2])
})

test("Повреждение одного файла ZIP не мешает разобрать другую дорожку", async () => {
  assert.equal(crc32(bytes), 0xcbf43926)
  assert.equal(crc32(bytes.subarray(5), crc32(bytes.subarray(0, 5))), 0xcbf43926)
  const archive = writeZip(["a.wav", "b.wav"].map((name) => ({ name, data: new Blob([bytes]), checksum: crc32(bytes) })))
  const data = new Uint8Array(await archive.arrayBuffer())
  data[35] ^= 0xff
  const entries = await readZip(new Blob([data]), 32, signal)
  await assert.rejects(entries[0].read(signal), /Повреждён/)
  const valid = await entries[1].read(signal)
  assert.equal(await valid.text(), "123456789")
  await assert.rejects(readZip(archive.slice(0, -1), 32, signal), /Повреждён/)
  assert.throws(() => writeZip([{ name: "../a.wav", data: valid, checksum: crc32(bytes) }]))
})

test("Deflate проверяет фактическую длину, ограничение на запись и флаг шифрования", async () => {
  const compressed = Uint8Array.from(deflateRawSync(bytes))
  const archive = writeZip([{ name: "a.wav", data: new Blob([compressed]), checksum: crc32(bytes) }])
  const data = await archive.arrayBuffer()
  const header = new DataView(data)
  const central = 30 + 5 + compressed.length
  header.setUint16(8, 8, true)
  header.setUint16(central + 10, 8, true)
  header.setUint32(22, bytes.length, true)
  header.setUint32(central + 24, bytes.length, true)
  async function unpack(limit = 32) {
    const [entry] = await readZip(new Blob([data]), limit, signal)
    return entry.read(signal)
  }
  assert.equal(await (await unpack()).text(), "123456789")
  await assert.rejects(unpack(5), /Слишком большой/)
  header.setUint32(22, 1, true)
  header.setUint32(central + 24, 1, true)
  await assert.rejects(unpack(), /Повреждён/)
  header.setUint16(central + 8, 1, true)
  await assert.rejects(unpack(), /паролем/)
})

test("Отмена действует до создания аудиоконтекста, для пустого микса нет рендера", async () => {
  const aborted = AbortSignal.abort()
  const master = { low: 0, mid: 0, high: 0, gain: 0, ceiling: -1 }
  const progress = () => {}
  await assert.rejects(importStems([], [], progress, aborted), { name: "AbortError" })
  await assert.rejects(exportMix([], master, "zip", progress, aborted), { name: "AbortError" })
  await assert.rejects(exportMix([], master, "wav24", progress, signal), /Включите/)
})
