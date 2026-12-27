import assert from "node:assert/strict"
import test from "node:test"
import { validateWavFormat, validateWavFormatPrefix } from "./wav-validation"
import { parseWavFmtChunk, validateWavStereoFromPrefix } from "./wav-parse-stereo"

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
