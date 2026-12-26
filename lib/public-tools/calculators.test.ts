import test from "node:test"
import assert from "node:assert/strict"
import { detectTempo, noteTime, parseTempo, reverbTimes, rhythms, tempoFromTaps } from "./tempo"
import { royalties, type RoyaltyData } from "./royalties"
import { buildPrompt, promptExamples } from "./prompt"

test("Интервалы дилея и хвост при 120 BPM", () => {
  assert.deepEqual(noteTime(120, 4), { ms: 500, hz: 2 })
  assert.equal(noteTime(120, 8, rhythms["С точкой"]).ms, 375)
  assert.ok(Math.abs(noteTime(120, 8, rhythms.Триоль).ms - 166.6667) < 0.001)
  assert.deepEqual(reverbTimes(120, 4, 64), { total: 2000, pre: 31.25, decay: 1968.75 })
  assert.equal(parseTempo("125,25"), 125.25)
  for (const raw of ["", "0", "19", "401", "1e2", "Infinity"]) assert.equal(parseTempo(raw), null)
  assert.equal(tempoFromTaps([0, 500, 1010, 1500, 2500]), 120)
})

function clicks(bpm: number, rate = 16000) {
  const values = new Float32Array(rate * 24)
  for (let beat = 0; bpm > 0 && beat * 60 < bpm * 24; beat++) {
    const start = Math.round(beat * 60 * rate / bpm)
    for (let j = 0; j < rate / 25; j++) values[start + j] = Math.sin(j * 500 / rate) * Math.exp(-j * 90 / rate)
  }
  return { length: values.length, numberOfChannels: 1, sampleRate: rate, getChannelData: () => values }
}

test("Распознавание BPM на разных фрагментах, включая двойной темп", () => {
  for (const tempo of [60, 75, 90, 100, 120, 128, 137, 160, 180, 200]) {
    const result = detectTempo(clicks(tempo), 1.3, 21.7)
    assert.ok(result && Math.abs(result.bpm - tempo) < 0.6, tempo + " -> " + result?.bpm)
  }
  assert.equal(detectTempo(clicks(0), 0, 15), null)
  assert.equal(detectTempo(clicks(120), 0, 3), null)
})

test("Разметка ударов по границам блоков 1024 сэмпла не должна снижать темп вдвое", () => {
  const sampleRate = 16000
  const values = Float32Array.from({ length: 12 * sampleRate }, (_, i) => {
    const time = Math.floor(i * 3 / 1024) * 1024 / 48000
    return time % 0.5 < 0.052 ? Math.sin(2 * Math.PI * 110 * i / sampleRate) : 0
  })
  const result = detectTempo({ sampleRate, numberOfChannels: 1, length: values.length, getChannelData: () => values }, 0, 12)
  assert.equal(result?.bpm, 120)
})

const sample: RoyaltyData = {
  mode: "report", amount: "10 000,00", rate: "", plays: "100000", afterFees: false, fee: "10", shares: ["60", "40"],
}
test("Начисления, доли и комиссия по отчёту", () => {
  assert.deepEqual(royalties(sample), { gross: 1000000, deduction: 100000, net: 900000, parts: [540000, 360000], perPlay: 0.1 })
  const zero = royalties({ ...sample, afterFees: true, plays: "0" })
  assert.equal(zero.net, 1000000)
  assert.equal(zero.perPlay, null)
  assert.ok(royalties({ ...sample, shares: ["60", "50"] }).error)
  assert.ok(royalties({ ...sample, plays: "-30" }).error)
  assert.ok(royalties({ ...sample, fee: "100,01" }).error)
})

test("Округление до копеек и прогноз только по пользовательской ставке", () => {
  assert.deepEqual(royalties({ ...sample, amount: "0,05", shares: ["50", "50"], afterFees: true }).parts, [3, 2])
  assert.ok(royalties({ ...sample, mode: "estimate" }).error)
  assert.equal(royalties({ ...sample, mode: "estimate", rate: "0,00001235" }).gross, 124)
  assert.equal(royalties({ ...sample, mode: "estimate", rate: "0.001005" }).gross, 10050)
})

test("Без вокала не указывается язык, а текстовые настройки сохраняются", () => {
  const prompt = buildPrompt(promptExamples[1])
  assert.match(prompt, /без вокала/)
  assert.doesNotMatch(prompt, /язык/)
  assert.ok(prompt.includes(promptExamples[1].instruments))
  assert.match(buildPrompt(promptExamples[0]), /язык - русский/)
})
