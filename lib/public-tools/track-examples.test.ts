import assert from "node:assert/strict"
import test from "node:test"
import { shiftPitch } from "./pitch-shift"
import { analyze } from "./track-analysis"

const rate = 48000

// Stationary test frequencies only, no playback, beat or melody.
function calibration(components: [hz: number, gain: number][]) {
  const signal = new Float32Array(rate * 2)
  for (const [hz, gain] of components) {
    const increment = 2 * Math.PI * hz / rate
    for (let i = 0; i < signal.length; i++) signal[i] += gain * Math.sin(i * increment)
  }
  return signal
}

test("tonalnost-bita: primary and alternative estimates depend on relative energy", () => {
  const frequencies: [number, number][] = [[261.63, .1], [329.63, .1], [392, .1]]
  const input = calibration([[220, .1], ...frequencies])
  const louder = calibration([[220, .12], ...frequencies])
  assert.deepEqual(analyze([input], rate).key, { name: "C мажор", alternative: "A минор" })
  assert.deepEqual(analyze([louder], rate).key, { name: "A минор", alternative: "C мажор" })
})

test("tonalnost-bita: the pitch editor preserves duration on both trial shifts", () => {
  const major = calibration([[261.63, .22], [329.63, .1], [392, .1]])
  const minor = calibration([[220, .22], [261.63, .1], [329.63, .1]])
  assert.equal(analyze([major], rate).key?.name, "C мажор")
  assert.equal(analyze([minor], rate).key?.name, "A минор")
  for (const [steps, key] of [[-1, "A♭ минор"], [-2, "G минор"]] as const) {
    const output = shiftPitch([minor], rate, steps)
    assert.equal(output[0].length, minor.length)
    assert.equal(analyze(output, rate).key?.name, key)
  }
})

test("klipping-zvuka: five adjacent full-scale samples from 00:02 produce one warning with pre-roll", () => {
  // The graph in public/blog/artist-guides/clip-samples.svg covers samples 95 995 to 96 009.
  const pulse = new Float32Array(4 * rate)
  pulse.set([0, .35, .61, .84, .96, 1, 1, 1, 1, 1, .96, .84, .61, .35, 0], 2 * rate - 5)
  const quiet = pulse.map(value => value / 2)
  const result = analyze([pulse, quiet], rate)
  assert.equal(result.peakDb, 0)
  assert.equal(result.clips, 1)
  const issue = result.findings.find(finding => finding.title === "Возможный клиппинг")
  assert.equal(issue?.start, 1.5)
  assert.equal(issue?.end, 3)

  pulse.fill(.96, 2 * rate + 2, 2 * rate + 5)
  assert.equal(analyze([quiet, pulse], rate).clips, 0)
  pulse[2 * rate + 2] = 1
  assert.equal(analyze([quiet, pulse], rate).clips, 1)
})
