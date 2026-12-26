import assert from "node:assert/strict"
import test from "node:test"
import { encodeWav } from "../tools-slowed-reverb-dsp"
import { validateWavFormat } from "../wav-validation"
import { parseWavFmtChunk } from "../wav-parse-stereo"
import { shiftPitch } from "./pitch-shift"
import { trimAudio } from "./trim-audio"

function stereo(samples: Float32Array<ArrayBuffer>) {
  return {
    numberOfChannels: 2, sampleRate: 44100, length: samples.length, duration: samples.length / 44100,
    getChannelData: (_channel: number) => samples,
  }
}

test("WAV 16 и 24 бит проходят ту же проверку, что и кабинет", async () => {
  const input = stereo(Float32Array.from([-1, 0, 0.5, 1]))
  for (const bits of [16, 24] as const) {
    const file = new Uint8Array(await encodeWav(input, bits).arrayBuffer())
    assert.equal(file.byteLength, 44 + 2 * input.length * bits / 8)
    assert.equal(validateWavFormat(file), null)
    assert.equal(parseWavFmtChunk(file)?.bitsPerSample, bits)
    assert.equal(file[44 + bits / 8 - 1], 128)
    assert.equal(file.at(-1), 127)
  }
})

test("Обрезка сохраняет исходник, плавные края и длину в сэмплах", async () => {
  const source = stereo(new Float32Array(44100).fill(0.5))
  const part = { start: 0.25, end: 0.75, fadeIn: 0.1, fadeOut: 0.1 }
  const wav = new DataView(await trimAudio(source, part).arrayBuffer())
  assert.equal(wav.byteLength, 44 + 22050 * 4)
  assert.equal(wav.getInt16(44, true), 0)
  assert.ok(wav.getInt16(44 + 10000 * 4, true) > 16000)
  assert.equal(wav.getInt16(wav.byteLength - 2, true), 0)
  assert.equal(source.getChannelData(0)[11025], 0.5)
  assert.throws(() => trimAudio(source, { ...part, fadeIn: 0.5 }))
})

test("Сдвиг на октаву сохраняет длительность и согласованность каналов", () => {
  const samples = Float32Array.from({ length: 44100 }, (_, i) => Math.sin(2 * Math.PI * 440 * i / 44100))
  for (const steps of [-12, 12]) {
    const [left, right] = shiftPitch([samples, samples], 44100, steps)
    assert.equal(left.length, samples.length)
    assert.deepEqual(left, right)
    let rising = 0
    for (let i = 1; i < left.length; i++) {
      if (left[i] >= 0 && left[i - 1] < 0) rising++
    }
    assert.ok(Math.abs(rising - (steps > 0 ? 880 : 220)) < 4)
  }
})
