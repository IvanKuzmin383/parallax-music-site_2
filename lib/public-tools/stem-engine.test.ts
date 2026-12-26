import assert from "node:assert/strict"
import test from "node:test"
import { activeStems, makeStem, mixDuration, recommendMaster, recommendStem, renderMix, type Role } from "./stem-engine"

function fixture(samples: Float32Array, right?: Float32Array) {
  return {
    numberOfChannels: right ? 2 : 1, sampleRate: 44100, length: samples.length, duration: samples.length / 44100,
    getChannelData: (i: number) => i && right ? right : samples,
  } as AudioBuffer
}

function tone(hz: number, peak = .5) {
  return Float32Array.from({ length: 4410 }, (_, i) => peak * Math.sin(2 * Math.PI * hz * i / 44100))
}

test("Роль стема определяется по суффиксу и сочетаниям слов на русском и английском", () => {
  const cases: Record<Role, string[]> = {
    drums: ["bass drum.wav", "02 DRUMS.wav"], bass: ["Бас-гитара.mp3", "808.wav"],
    vocals: ["Вокал.flac", "Lead Vocals.wav"], backing: ["04 - Backing_Vocals.wav", "Бэк вокал.wav"],
    music: ["Без вокала.wav", "No Vocals.ogg"], guitar: ["Песня - Guitars.wav"],
    keys: ["Music-Piano.wav"], synth: ["pad.wav"], strings: ["Скрипка.wav"],
    brass: ["BRASS.ogg"], percussion: ["Shaker.wav"], fx: ["song.SFX.wav"], other: ["дорожка.zip", "Music - Other.wav"],
  }
  for (const [role, names] of Object.entries(cases)) {
    for (const name of names) assert.equal(makeStem("a", name, fixture(new Float32Array(2))).role, role, name)
  }
})

test("Анализ различает частотные полосы, учитывает оба канала и сохраняет исходник", () => {
  for (const [band, hz] of [["low", 60], ["mid", 1000], ["high", 13000]] as const) {
    const source = tone(hz), right = source.map((v) => -v)
    const { stats } = makeStem("a", "bass", fixture(source, right))
    assert.ok(Math.abs(stats.rms - .5 / Math.SQRT2) < .001)
    assert.ok(Math.abs(stats.peak - .5) < .001)
    assert.ok(stats[band] > Math.max(stats.low, stats.mid, stats.high) - .0001)
    assert.deepEqual(source, tone(hz))
  }
})

test("Тишина не усиливается, недопустимые отсчёты и пустые файлы отклоняются", () => {
  const quiet = makeStem("a", "Вокал", fixture(new Float32Array(200)))
  assert.deepEqual(quiet.params, { gain: 0, pan: 0, low: 0, mid: 0, high: 0, width: 100, drive: 0, reverb: 0 })
  assert.equal(recommendMaster([quiet]).gain, 0)
  assert.throws(() => makeStem("a", "Вокал", fixture(new Float32Array([]))))
  assert.throws(() => makeStem("a", "Вокал", fixture(new Float32Array([0, NaN]))))
})

test("Автоматический баланс зависит от сигнала, категории и включённых дорожек", () => {
  const loud = makeStem("1", "bass", fixture(tone(80, .9)))
  const soft = makeStem("2", "bass", fixture(tone(80, .03)))
  assert.ok(loud.params.gain < soft.params.gain)
  assert.notDeepEqual(loud.params, recommendStem("vocals", loud.stats))
  assert.equal(loud.params.reverb, 0)
  const master = recommendMaster([soft])
  assert.deepEqual(recommendMaster([soft, { ...loud, mute: true }]), master)
  assert.ok(recommendMaster([soft, loud]).gain < master.gain)
})

test("Mute и Solo учитываются вместе, общая шкала сохраняет длину и активный хвост", () => {
  const a = makeStem("a", "vocals", fixture(tone(600)))
  const b = makeStem("b", "bass", fixture(new Float32Array(44100)))
  assert.equal(mixDuration([a, b]), 1.5)
  assert.equal(mixDuration([{ ...a, mute: true }, b]), 1)
  assert.deepEqual(activeStems([a, { ...b, solo: true }]).map((t) => t.id), ["b"])
  assert.deepEqual(activeStems([{ ...a, solo: true }, { ...b, solo: true, mute: true }]).map((t) => t.id), ["a"])
  assert.deepEqual(activeStems([{ ...a, mute: true }, { ...b, mute: true }]), [])
  assert.equal(mixDuration([]), 0)
})

test("Экспорт отклоняет пустую сессию и неверный размер до выделения аудиобуфера", async () => {
  const stem = makeStem("1", "keys", fixture(tone(500)))
  await assert.rejects(renderMix([{ ...stem, mute: true }], null, .1), /Включите/)
  for (const length of [0, -1, NaN, Infinity, 1e9]) {
    await assert.rejects(renderMix([stem], null, length), /длительность/)
  }
})
