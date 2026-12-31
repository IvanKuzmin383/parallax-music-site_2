import test from "node:test"
import assert from "node:assert/strict"
import { analyze } from "./track-analysis"
import { matchLevels } from "./track-player"
import { structure, suggestions } from "./track-structure"

function tone(rate: number, hz: number, duration: number, amplitude = .1) {
  return Float32Array.from({ length: rate * duration }, (_, i) => amplitude * Math.sin(2 * Math.PI * hz * i / rate))
}
function near(actual: number | null, expected: number, tolerance = .1) {
  assert.ok(actual !== null && Math.abs(actual - expected) < tolerance, String(actual) + " vs " + expected)
}

test("Stereo 1 kHz calibration, two rates, A/B gain and short-term levels", () => {
  const loud = tone(48000, 1000, 5), quiet = tone(44100, 1000, 5, .05)
  const a = analyze([loud, loud], 48000), b = analyze([quiet, quiet], 44100)
  near(a.lufs, -20)
  near(a.rms, -23.01)
  near(a.trueDb, -20)
  near(a.crest, 3.01)
  near(a.correlation, 1)
  near(a.width, 0)
  near(a.distribution[4], 100)
  near(a.short[1], -20)
  near(a.range, 0)
  near(b.lufs, -26.02)
  const gains = matchLevels(a, b)
  assert.ok(gains)
  near(gains[0], -6.02)
  near(gains[1], 0)
  const mono = analyze([loud], 48000)
  const monoGains = matchLevels(a, mono)
  assert.ok(monoGains)
  near(monoGains[0], 0)
  near(monoGains[1], 0)
  assert.equal(a.key, null)
})

test("Anti-phase bass remains visible in the spectrum and is flagged at the right second", () => {
  const left = tone(44100, 90, 5)
  const right = left.map((v, i) => i >= 44100 && i < 132300 ? -v : v)
  const a = analyze([left, right], 44100)
  assert.ok(a.distribution[1] > 99)
  near(a.bandWidth[1], 40, 1)
  const issue = a.findings.find(f => f.title.includes("Бас"))
  assert.equal(issue?.start, 1)
  assert.equal(issue?.end, 3)
})

test("Silence, short mono and hard clipping do not produce spurious music metadata", () => {
  const a = analyze([new Float32Array(44100 * 12)], 44100)
  assert.ok(a.silent)
  assert.equal(a.key, null)
  assert.equal(a.tempo, null)
  assert.equal(a.lufs, null)
  assert.equal(a.width, null)
  assert.equal(matchLevels(a, a), null)
  assert.deepEqual(suggestions(a.shape, 12, 10), [])
  const samples = new Float32Array(4800)
  samples.fill(1, 200, 205)
  const short = analyze([samples], 48000)
  assert.equal(short.lufs, null)
  assert.equal(short.clips, 1)
  assert.equal(short.short.length, 0)
  assert.ok(short.findings.some(f => f.title.includes("клиппинг")))
})

test("Intersample peak exceeds sample peak", () => {
  const x = Float32Array.from({ length: 48000 }, (_, i) => .8 * (i % 4 < 2 ? 1 : -1))
  const a = analyze([x], 48000)
  near(a.peakDb, -1.94)
  assert.ok(a.trueDb !== null && a.trueDb > 0)
})

test("Quiet intervals exclude digital silence and keep the -60 dBFS boundary for pauses", () => {
  const noise = tone(44100, 330, 5, .001)
  noise.fill(0, 0, 44100)
  noise.set(tone(44100, 660, 1, .2), 4 * 44100)
  const a = analyze([noise], 44100)
  near(a.pauseLevel, -63.01)
  assert.ok(a.intro >= 4)
  assert.ok(a.lufs !== null)
  assert.equal(a.cutoff, null)
})

test("Pitch profile from simultaneous test frequencies", () => {
  const x = tone(44100, 261.63, 2, .22)
  for (const hz of [329.63, 392]) {
    const harmonic = tone(44100, hz, 2)
    for (let i = 0; i < x.length; i++) x[i] += harmonic[i]
  }
  assert.equal(analyze([x], 44100).key?.name, "C мажор")
})

test("Non-adjacent recurring sections and bounded, non-overlapping suggestions", () => {
  const frames = Array.from({ length: 60 }, (_, i) => ({
    tones: [i % 2, 1 - i % 2], energy: [i % 3, 1], bassSide: 0,
  }))
  const shape = structure(frames, frames.map(() => -15), 60)
  assert.ok(shape.sections.some(s => s.repeat !== undefined))
  const items = suggestions(shape, 60, 15)
  assert.equal(items.length, 3)
  for (const p of items) {
    assert.ok(p.start >= 0 && p.start + 15 <= 60)
    assert.ok(items.every(q => q === p || Math.abs(p.start - q.start) >= 15))
  }
  assert.deepEqual(suggestions(shape, 60, 61), [])
})
