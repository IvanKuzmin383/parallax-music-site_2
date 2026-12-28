import assert from "node:assert/strict"
import test from "node:test"
import { createStudioAnalysis, type AudioFrame } from "./analysis"

function source(sampleRate: number, ...channels: Float32Array<ArrayBuffer>[]) {
  return {
    numberOfChannels: channels.length, sampleRate, length: channels[0].length,
    duration: channels[0].length / sampleRate,
    getChannelData: (i: number) => channels[i],
  } as AudioBuffer
}

function check({ spectrum, wave, ...meters }: AudioFrame) {
  assert.equal(spectrum.length, 64)
  assert.equal(wave.length, 256)
  assert.ok(wave.every(sample => Math.abs(sample) <= 1))
  assert.ok(spectrum.every(value => value >= 0 && value <= 1))
  assert.ok(Object.values(meters).every(value => value >= 0 && value <= 1))
}

for (const rate of [44100, 48000]) {
  const tone = (hz: number) => Float32Array.from({ length: rate }, (_, i) =>
    .8 * Math.sin(2 * Math.PI * hz * i / rate))

  test(`studio ${rate}: logarithmic bands, channel meters and antiphase`, () => {
    for (const [hz, band] of [[55, "bass"], [120, "bass"], [1000, "mid"], [8500, "high"], [15000, "high"]] as const) {
      const signal = tone(hz)
      const mono = createStudioAnalysis(source(rate, signal), 0, 1)(.5)
      check(mono)
      const peak = mono.spectrum.indexOf(Math.max(...mono.spectrum))
      const expected = Math.floor(64 * Math.log(hz / 35) / Math.log(16000 / 35))
      assert.ok(Math.abs(peak - expected) <= 1, hz + " Hz at bin " + peak)
      assert.ok(mono[band] > .7 && mono.hit < .03)
      assert.equal(mono.left, mono.right)
      const anti = createStudioAnalysis(source(rate, signal, signal.map(v => -v)), 0, 1)(.5)
      check(anti)
      assert.ok(anti[band] > .7)
      assert.deepEqual(anti.wave, mono.wave)
    }
    const right = createStudioAnalysis(source(rate, new Float32Array(rate), tone(500)), 0, 1)(8 / 30)
    assert.equal(right.left, 0)
    assert.ok(right.right > .7 && right.wave.some(v => Math.abs(v) > .7))
  })

  test(`studio ${rate}: attack, decay and silence on both sides of a selection`, () => {
    const empty = createStudioAnalysis(source(rate, new Float32Array(rate)), 0, 1)(.5)
    check(empty)
    assert.deepEqual(empty, {
      spectrum: new Float32Array(64), wave: new Float32Array(256),
      left: 0, right: 0, bass: 0, mid: 0, high: 0, energy: 0, hit: 0,
    })
    const pulse = source(rate, tone(90).fill(0, 0, rate / 2).fill(0, rate * .7))
    const sample = createStudioAnalysis(pulse, 0, 1)
    assert.ok(sample(.5).hit > .75)
    assert.ok(sample(29 / 30).hit < .1)
    assert.ok(sample(21 / 30).bass > sample(25 / 30).bass)
    assert.deepEqual(createStudioAnalysis(pulse, 0, .5)(.5), empty)
    assert.deepEqual(createStudioAnalysis(pulse, .7, .3)(0), empty)
  })
}

test("studio: seek and replay match after cache eviction, channel view detachment and a nonzero offset", () => {
  const rate = 44100
  let data = Float32Array.from({ length: rate * 17 }, (_, i) =>
    i % rate < rate / 3 ? .8 * Math.sin(2 * Math.PI * 90 * i / rate) : 0)
  const buffer = source(rate, data)
  let reads = 0
  buffer.getChannelData = () => { reads++; return data }
  const sequential = createStudioAnalysis(buffer, 1, 15)
  const frames = Array.from({ length: 450 }, (_, i) => sequential(i / 30))
  frames.forEach(check)
  assert.ok(frames.some(frame => frame.hit > .8))
  const seek = createStudioAnalysis(buffer, 1, 15)
  const preview = seek(0)
  const firstReads = reads
  preview.wave.fill(1)
  preview.spectrum.fill(1)
  assert.deepEqual(seek(.02), frames[0])
  assert.equal(reads, firstReads)
  data = structuredClone(data, { transfer: [data.buffer] })
  for (const i of [449, 317, 0, 56, 167, 274, 375, 130, 411, 96, 7, 311, 448, 1]) {
    assert.deepEqual(seek(i / 30), frames[i])
    assert.deepEqual(sequential(i / 30), frames[i])
  }
  assert.deepEqual(seek(-1), frames[0])
  assert.deepEqual(seek(15), frames[449])
  assert.deepEqual(seek(.5), createStudioAnalysis(source(rate, data.slice(rate, 16 * rate)), 0, 15)(.5))
  assert.throws(() => createStudioAnalysis(buffer, -1, 1), RangeError)
  assert.throws(() => createStudioAnalysis(buffer, 0, 0), RangeError)
})
