import assert from "node:assert/strict"
import { mkdtemp, readFile, readdir, rmdir, unlink, writeFile } from "node:fs/promises"
import path from "node:path"
import test from "node:test"
import { validateWavFormatFromFilePath } from "./node-wav-validation"
import { sliceWavPreview } from "./smartlink-preview-audio"
import { validateWavFormat, validateWavFormatPrefix } from "./wav-validation"
import { checkWavFileIsStereo, parseWavFmtChunk, validateWavStereoFromPrefix } from "./wav-parse-stereo"

function wav(dataBytes = 4, bits = 16, channels = 2, sampleRate = 44100) {
  const blockAlign = channels * bits / 8
  const bytes = Buffer.alloc(44 + dataBytes + (dataBytes & 1))
  bytes.write("RIFF", 0)
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write("WAVEfmt ", 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(channels, 22)
  bytes.writeUInt32LE(sampleRate, 24)
  bytes.writeUInt32LE(sampleRate * blockAlign, 28)
  bytes.writeUInt16LE(blockAlign, 32)
  bytes.writeUInt16LE(bits, 34)
  bytes.write("data", 36)
  bytes.writeUInt32LE(dataBytes, 40)
  return bytes
}

// Несколько кадров тишины, расширенный заголовок WAVEFORMATEXTENSIBLE.
function extensible(dataBytes = 4, bits = 16, channels = 2, sampleRate = 44100) {
  const pcm = wav(dataBytes, bits, channels, sampleRate)
  const bytes = Buffer.concat([pcm.subarray(0, 36), Buffer.alloc(24), pcm.subarray(36)])
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.writeUInt32LE(40, 16)
  bytes.writeUInt16LE(0xfffe, 20)
  bytes.writeUInt16LE(22, 36)
  bytes.writeUInt16LE(bits, 38)
  bytes.writeUInt32LE((1 << channels) - 1, 40)
  Buffer.from("0100000000001000800000aa00389b71", "hex").copy(bytes, 44)
  return bytes
}

test("PCM EXTENSIBLE распознаётся по полному GUID на границах префикса", async () => {
  for (const bytes of [extensible(), extensible(6, 24), extensible(18, 24, 6)]) {
    assert.equal(parseWavFmtChunk(bytes)?.audioFormat, 1)
    assert.equal(validateWavFormatPrefix(bytes.subarray(0, 59), bytes.length), undefined)
    assert.equal(validateWavFormatPrefix(bytes.subarray(0, 67), bytes.length), undefined)
    assert.equal(validateWavFormatPrefix(bytes.subarray(0, 68), bytes.length), null)
    assert.equal(validateWavFormat(bytes), null)
    const file = new File([Uint8Array.from(bytes)], "silence.wav")
    assert.equal(await checkWavFileIsStereo(file), null)
  }
  const mono = extensible(2, 16, 1)
  assert.ok(validateWavStereoFromPrefix(mono))
  assert.ok(validateWavFormat(mono))
  assert.ok(validateWavFormatPrefix(mono, mono.length, "mastering"))
  assert.equal(validateWavFormatPrefix(mono, mono.length, "online-mastering"), null)
  const otherRate = extensible(4, 16, 2, 48000)
  assert.ok(validateWavFormat(otherRate))
  assert.equal(validateWavFormatPrefix(otherRate, otherRate.length, "mastering"), null)
  const packed = extensible(6, 24)
  packed.writeUInt32LE(0, 40) // расположение каналов не задано
  packed.writeUInt16LE(16, 38)
  assert.equal(validateWavFormat(packed), null)
  packed.writeUInt16LE(20, 38)
  assert.ok(validateWavFormat(packed))
  assert.ok(validateWavFormatPrefix(packed, packed.length, "online-mastering"))
})

test("чужой кодек, поддельный GUID и некорректные поля EXTENSIBLE не проходят проверку релиза", () => {
  for (const [offset, value] of [
    [16, 38], [20, 999], [28, 1], [32, 2], [36, 21], [36, 23], [38, 0], [38, 24],
    [40, 1], [44, 3], [44, 999], [58, 0], [64, 8],
  ]) {
    const bytes = extensible()
    bytes.writeUInt16LE(value, offset)
    assert.ok(validateWavFormat(bytes), "поле WAV " + offset + " = " + value)
  }
  for (const bytes of [extensible(0), extensible(2), extensible(8, 32), extensible().subarray(0, -1)]) {
    assert.ok(validateWavFormat(bytes))
  }
  const second = extensible()
  second.writeUInt32LE(3, 44)
  const duplicate = Buffer.concat([extensible().subarray(0, 60), second.subarray(12)])
  duplicate.writeUInt32LE(duplicate.length - 8, 4)
  assert.ok(validateWavFormat(duplicate))
})

test("сервер и WAV-превью без FFmpeg читают одинаковый формат, сохраняют маску и выравнивание", async t => {
  const dir = await mkdtemp(path.join(process.cwd(), "_tmp_wav_ext_"))
  t.after(async () => {
    for (const name of await readdir(dir)) await unlink(path.join(dir, name))
    await rmdir(dir)
  })
  const sourceWavPath = path.join(dir, "source.wav")
  const slice = (name: string) => sliceWavPreview({ sourceWavPath, destPath: path.join(dir, name), startSec: 1 })
  for (const [name, bytes, header, frame] of [
    ["classic.wav", wav(88200 * 4), 44, 4],
    ["extended.wav", extensible(88201 * 9, 24, 3), 68, 9],
  ] as const) {
    await writeFile(sourceWavPath, bytes)
    assert.equal(await validateWavFormatFromFilePath(sourceWavPath, [44, 59, 68]), null)
    await slice(name)
    const result = await readFile(path.join(dir, name))
    assert.equal(validateWavFormat(result), null)
    assert.equal(result.readUInt32LE(header - 4), bytes.readUInt32LE(header - 4) - 44100 * frame)
    assert.deepEqual(result.subarray(12, header - 8), bytes.subarray(12, header - 8))
    assert.deepEqual(await readFile(sourceWavPath), bytes)
  }
  const bad = extensible(88200 * 4)
  bad[59] ^= 1
  await writeFile(sourceWavPath, bad)
  assert.ok(await validateWavFormatFromFilePath(sourceWavPath))
  await assert.rejects(slice("invalid.wav"), /unsupported wav/)
  assert.deepEqual((await readdir(dir)).sort(), ["classic.wav", "extended.wav", "source.wav"])
})

test("PCM требует непустой data и целые кадры с корректной шириной", () => {
  for (const bytes of [wav(0), wav(2), wav(5), wav(8, 24)]) {
    assert.ok(validateWavFormat(bytes))
    assert.ok(validateWavFormatPrefix(bytes, bytes.length, "mastering"))
  }
  const bad = wav()
  bad.writeUInt16LE(2, 32)
  assert.ok(validateWavFormat(bad))
  assert.equal(validateWavFormat(wav(6, 24)), null)
  assert.equal(validateWavFormat(wav(8, 16, 4)), null)
})

test("размер data ограничен и концом RIFF, и фактическим размером файла", () => {
  const bytes = wav(8)
  assert.ok(validateWavFormat(bytes.subarray(0, -4)))
  bytes.writeUInt32LE(bytes.length - 12, 4)
  assert.ok(validateWavFormat(bytes))
  const missing = wav()
  missing.write("JUNK", 36)
  assert.ok(validateWavFormat(missing))
})

test("для большого WAV достаточно префикса, включая только заголовок data", () => {
  const header = wav().subarray(0, 44)
  const dataBytes = 60 * 1024 * 1024
  header.writeUInt32LE(dataBytes + 36, 4)
  header.writeUInt32LE(dataBytes, 40)
  assert.equal(validateWavFormatPrefix(header, dataBytes + 44), null)
  assert.ok(validateWavFormatPrefix(header, dataBytes + 40))
  assert.equal(validateWavStereoFromPrefix(header), null)
})

test("нечётный блок с выравниванием, смещённый буфер и граница префикса", () => {
  const bytes = wav()
  const junk = Buffer.from([74, 85, 78, 75, 1, 0, 0, 0, 1, 0])
  const file = Buffer.concat([Buffer.alloc(7), bytes.subarray(0, 12), junk, bytes.subarray(12)]).subarray(7)
  file.writeUInt32LE(file.length - 8, 4)
  assert.equal(parseWavFmtChunk(file)?.bitsPerSample, 16)
  assert.equal(validateWavFormatPrefix(file.subarray(0, 48), file.length), undefined)
  assert.equal(validateWavFormat(file), null)
})

test("мастеринг сохраняет собственные требования к частоте и каналам", () => {
  const bytes = wav(4, 16, 2, 48000)
  assert.ok(validateWavFormat(bytes))
  assert.equal(validateWavFormatPrefix(bytes, bytes.length, "mastering"), null)
  const mono = wav(4, 16, 1)
  assert.ok(validateWavFormatPrefix(mono, mono.length, "mastering"))
})
