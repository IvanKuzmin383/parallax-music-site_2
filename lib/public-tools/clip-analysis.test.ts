import { strict as assert } from "node:assert"
import { test } from "node:test"
import { analyseClip, clipLevels, planClip } from "./clip-analysis"

function testAudio(duration: number, signal: (t: number, i: number) => number) {
  const sampleRate = 16000
  const left = Float32Array.from({ length: Math.floor(duration * sampleRate) }, (_, i) => signal(i / sampleRate, i))
  const right = left.map(sample => -sample)
  return { sampleRate, length: left.length, numberOfChannels: 2, getChannelData: (i: number) => i ? right : left }
}

test("Карта различает тембры с одинаковой мощностью и воспроизводит результат", () => {
  const buffer = testAudio(6, (t, i) => t < 2 ? 0 : t < 4 ? Math.sign(Math.sin(t * Math.PI * 200)) * 0.6 : (i % 2 ? 0.6 : -0.6))
  const map = analyseClip(buffer)
  assert.deepEqual(map, analyseClip(buffer))
  assert.equal(clipLevels(map, 1).energy, 0)
  assert.ok(clipLevels(map, 2).pulse > 0)
  assert.ok(clipLevels(map, 3).energy > 0.9)
  assert.notEqual(map.labels[75], map.labels[125])
})

test("Короткая тишина не даёт ложных пиков или пустых сцен", () => {
  const map = analyseClip(testAudio(1, () => 0))
  assert.ok(map.novelty.every(value => value === 0))
  assert.deepEqual(planClip(map, 0, 1, 6), [{ start: 0, end: 1, visual: 0 }])
})

test("Сцены полностью покрывают выбранный фрагмент без пропусков и повторов", () => {
  const map = analyseClip(testAudio(20, (t, i) => t % 3 < 1 ? i % 2 : 0))
  for (const pace of [2, 4, 6]) {
    const scenes = planClip(map, 3.275, 16.725, pace)
    assert.equal(scenes[0].start, 0)
    assert.equal(scenes.at(-1)?.end, 16.725)
    assert.equal(scenes.length, Math.round(16.725 / pace))
    for (let i = 1; i < scenes.length; i++) {
      assert.equal(scenes[i].start, scenes[i - 1].end)
      assert.ok(scenes[i].end > scenes[i].start)
      assert.notEqual(scenes[i].visual, scenes[i - 1].visual)
    }
  }
})

test("Переход тяготеет к звуковой атаке в окне вокруг монтажной точки", () => {
  const map = analyseClip(testAudio(8, (t, i) => t >= 4.4 ? i % 2 : 0))
  const [first] = planClip(map, 0, 8, 4)
  assert.equal(first.end, 4.4)
})
