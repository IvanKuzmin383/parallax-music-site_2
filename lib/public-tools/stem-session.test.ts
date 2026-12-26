import assert from "node:assert/strict"
import test from "node:test"
import { makeStem, type Stem } from "./stem-engine"
import { autoBalance, mixerHistory, prepareSession, type MixHistory } from "./stem-session"

function file(name: string, duration = 3): Stem {
  const values = Float32Array.of(.012, .04, -.11, .13)
  return makeStem(name, name, {
    duration, length: values.length, sampleRate: 44100, numberOfChannels: 1,
    getChannelData: () => values,
    copyFromChannel: (destination) => destination.set(values),
    copyToChannel: (source) => values.set(source),
  })
}

test("При сведении готовая копия не удваивает микс, один мастер играет самостоятельно", () => {
  const master = file("01 Full_Mix.wav")
  const stems = [file("Bass.wav"), file("Lead.wav", 2)]
  assert.equal(prepareSession([], [master]).prepared[0].mute, false)
  const { prepared, issues } = prepareSession([master], stems)
  assert.deepEqual(prepared.map((t) => t.mute), [true, false, false])
  assert.equal(issues.length, 2)
  assert.equal(master.mute, false)
})

test("Перемещения одного регулятора объединяются, смена сессии освобождает историю", () => {
  const mix = autoBalance([file("Drums.wav")])
  const first: MixHistory = { current: mix, undo: [], redo: [] }
  const adjust = (s: MixHistory, gain: number, at: number) => mixerHistory(s, {
    type: "change", group: "master.gain", at, mix: { ...mix, master: { ...mix.master, gain } },
  })
  const changed = adjust(adjust(first, 1, 150), 2, 295)
  assert.equal(changed.undo.length, 1)
  assert.equal(changed.current.tracks[0].audio, mix.tracks[0].audio)
  const restored = mixerHistory(changed, { type: "undo" })
  assert.equal(restored.current, mix)
  assert.equal(mixerHistory(restored, { type: "redo" }).current.master.gain, 2)
  assert.equal(adjust(restored, 6, 2500).redo.length, 0)
  const next = mixerHistory(changed, { type: "replace", mix: autoBalance([]) })
  assert.deepEqual(next.undo, [])
  assert.deepEqual(next.redo, [])
})
