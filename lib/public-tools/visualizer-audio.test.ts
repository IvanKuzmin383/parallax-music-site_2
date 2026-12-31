import assert from "node:assert/strict"
import test from "node:test"
import { createVisualizerMeter, type VisualizerFrame } from "./visualizer-audio"

function meter(sampleRate: number, ...channels: Float32Array<ArrayBuffer>[]) {
  return createVisualizerMeter({
    sampleRate, numberOfChannels: channels.length, length: channels[0].length,
    getChannelData: (index: number) => channels[index],
  })
}

function checkBounds(frame: VisualizerFrame) {
  assert.equal(frame.bands.length, 48)
  assert.equal(frame.wave.length, 128)
  assert.ok([frame.bass, frame.level, ...frame.bands].every(value => value >= 0 && value <= 1))
  assert.ok(frame.wave.every(value => value >= -1 && value <= 1))
}

function strongest(frame: VisualizerFrame) {
  return frame.bands.indexOf(Math.max(...frame.bands))
}

test("visualizer: silence, zero padding and non-sequential seeking are deterministic", () => {
  const hz = 44100
  const channel = new Float32Array(hz * 3)
  for (let i = 0; i < hz; i++) {
    channel[i] = .25 * Math.sin(2 * Math.PI * 80 * i / hz)
    channel[2 * hz + i] = .25 * Math.sin(2 * Math.PI * 3000 * i / hz)
  }
  const read = meter(hz, channel)
  const low = read(.5), high = read(2.5), silent = read(1.5)
  for (const frame of [low, high, silent, read(0), read(3)]) checkBounds(frame)
  assert.deepEqual(read(-5), read(0))
  assert.deepEqual(read(18), read(3))
  assert.equal(silent.bass + silent.level + Math.max(...silent.bands), 0)
  assert.ok(silent.wave.every(v => v === 0))
  assert.ok(low.bass > .5 && high.bass < .01)
  assert.ok(low.level > .4 && high.level > .4)
  assert.ok(Math.abs(strongest(low) - 7) <= 1)
  assert.ok(Math.abs(strongest(high) - 34) <= 1)
  assert.deepEqual(read(.5), low)
})

test("visualizer: stereo power includes the right channel and survives opposite phase", () => {
  const hz = 48000
  const signal = Float32Array.from({ length: hz }, (_, i) => .4 * Math.sin(2 * Math.PI * 120 * i / hz))
  const mono = meter(hz, signal)(.5)
  const rightOnly = meter(hz, new Float32Array(hz), signal)(.5)
  const opposite = meter(hz, signal, signal.map(n => -n))(.5)
  for (const frame of [mono, rightOnly, opposite]) {
    checkBounds(frame)
    assert.equal(strongest(frame), strongest(mono))
    assert.ok(Math.max(...frame.wave) > .3 && Math.min(...frame.wave) < -.3)
    assert.ok(frame.bass > .5)
  }
  assert.ok(rightOnly.level < mono.level)
  assert.equal(mono.level, opposite.level)
  assert.ok(Math.abs(mono.bass - opposite.bass) < 1e-6)
  assert.ok(mono.bands.every((v, i) => Math.abs(v - opposite.bands[i]) < 1e-5))
})

test("visualizer: short loud clips are bounded and analysis leaves samples intact", () => {
  const data = Float32Array.from({ length: 240 }, (_, i) => i < 120 ? 1.7 : -1.7)
  const original = data.slice()
  const at = meter(48000, data)
  const frame = at(.0025)
  checkBounds(frame)
  assert.equal(Math.max(...frame.wave), 1)
  assert.equal(Math.min(...frame.wave), -1)
  assert.deepEqual(data, original)
})
