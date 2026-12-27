import assert from "node:assert/strict"
import test from "node:test"
import { activeLine, inspectLrc, lrcText, parseLrc, readStamp, shiftRows, stamp } from "./lrc-editor"

test("LRC clock keeps hundredths across minute boundaries", () => {
  assert.equal(stamp(5999), "00:59.99")
  assert.equal(readStamp("0:59.999"), 6000)
  assert.equal(readStamp("1:00,1"), 6010)
  assert.equal(readStamp("100:04.25"), 600425)
  for (const bad of ["00:60", "00:-1.32", "1.5", "00:00.0012", "", "1:23:4567"]) assert.equal(readStamp(bad), null)
})

test("LRC expands repeated timestamps, preserves metadata and explicit timed gaps", () => {
  const song = parseLrc("\uFEFF[ar:Тест]\r\n[ti:Файл]\r\n[00:02][00:14.25]А\r\n[00:06.0]\r\n[00:07:50]Б")
  assert.equal(lrcText(song), "[ar:Тест]\n[ti:Файл]\n[00:02.00]А\n[00:06.00]\n[00:07.50]Б\n[00:14.25]А\n")
  assert.deepEqual(parseLrc(lrcText(song)), song)
  const { times, ready } = inspectLrc(song.rows)
  assert.equal(ready, true)
  assert.equal(activeLine(times, 199), -1)
  assert.equal(activeLine(times, 200), 0)
  assert.equal(activeLine(times, 602), 1)
  assert.equal(activeLine(times, 1425), 3)
})

test("LRC offset is applied once and draft timestamps round-trip", () => {
  const song = parseLrc("[offset:+250]\n[00:02]А\n\nБ\n[00:09.2]В")
  assert.equal(lrcText(song), "[00:01.75]А\nБ\n[00:08.95]В\n")
  assert.equal(inspectLrc(song.rows).first, 1)
  assert.deepEqual(parseLrc(lrcText(song)), song)
  assert.equal(parseLrc("[offset:-250]\n[00:00]А").rows[0].time, "00:00.25")
})

test("LRC validation prevents invalid order, duplicates and out-of-range cues", () => {
  const rows = parseLrc("[00:02.00]А\n[00:01.99]Б\n[00:02]В\n[00:03]Г").rows
  const report = inspectLrc(rows, 3)
  assert.equal(report.ready, false)
  assert.deepEqual(report.issues.map(Boolean), [false, true, true, true])
  assert.equal(inspectLrc([{ text: "", time: "0:10" }]).ready, false)
})

test("LRC bulk and per-line adjustments leave source untouched and reject overflow", () => {
  const rows = parseLrc("[00:00]А\n[00:02]Б").rows
  assert.equal(shiftRows(rows, -10), null)
  assert.equal(shiftRows(rows, 10, undefined, 2.1), null)
  assert.equal(shiftRows(rows, -10, 1)?.[1].time, "00:01.90")
  assert.equal(shiftRows(rows, 10)?.[0].time, "00:00.10")
  assert.equal(rows[1].time, "00:02.00")
})

test("LRC parser rejects malformed, binary and excessive inputs", () => {
  for (const input of ["", "[ar:Автор]", "А\0Б", "[00:61]Текст", "[00:01]А<00:02>Б", "А\n".repeat(1001)]) {
    assert.throws(() => parseLrc(input))
  }
})
