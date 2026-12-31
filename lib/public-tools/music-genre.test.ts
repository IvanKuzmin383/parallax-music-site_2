import { strict as assert } from "node:assert"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { sampleRate, sampleRecording, summarizeGenres } from "./music-genre"
import { createClassifier, windowSamples } from "./yamnet"

test("sampling ignores silence, respects the selection and handles opposite phases", () => {
  const left = new Float32Array(sampleRate * 36)
  const right = new Float32Array(left.length)
  const audio = { length: left.length, numberOfChannels: 2, getChannelData: (i: number) => i ? right : left }
  assert.equal(sampleRecording(audio, 0, 36).length, 0)
  left.fill(.2)
  right.fill(-.2)
  assert.equal(sampleRecording(audio, 0, 36).length, 18)
  const selection = sampleRecording(audio, 15, 30)
  assert.equal(selection.length, 15)
  for (const { time, samples } of selection) {
    assert.ok(time >= 15 && time + samples.length / sampleRate <= 30)
    assert.ok(Math.abs(samples[0]) > .19)
  }
})

function frame(time: number, rock: number, pop = 0, music = .99) {
  const scores = new Float32Array(276)
  scores[132] = music
  scores[214] = rock
  scores[211] = pop
  return { time, scores }
}

test("genre needs repeated evidence and reports a timestamp for the strongest example", () => {
  const result = summarizeGenres([frame(0, .1, .9), frame(5, .15), frame(9, .06)])
  assert.deepEqual(result.genres.map(g => g.english), ["Rock"])
  assert.equal(result.genres[0].time, 5)
  assert.equal(result.weak, false)
  assert.equal(summarizeGenres([frame(0, .15), frame(1, .1), frame(2, .5, 0, .01)]).genres.length, 0)
  assert.equal(summarizeGenres([frame(0, .9), frame(1, 0), frame(2, 0)]).genres.length, 0)
  assert.equal(summarizeGenres([0, 1, 2].map(n => frame(n, .08, .078))).weak, true)
})

test("packed YAMNet model does not assign a genre to silence or white noise", () => {
  const data = new Uint8Array(readFileSync("public/genre/yamnet-v1.bin"))
  assert.throws(() => createClassifier(data.buffer.slice(0, 64)))
  const predict = createClassifier(data.buffer)
  let seed = 155
  const frames = [0, 1, 2, 3].map(time => {
    const samples = new Float32Array(windowSamples)
    if (time) for (let i = 0; i < samples.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      samples[i] = seed / 4294967296 - .5
    }
    const scores = predict(samples)
    assert.ok(scores.every(value => value >= 0 && value <= 1))
    return { time, scores }
  })
  assert.equal(summarizeGenres(frames).genres.length, 0)
})
