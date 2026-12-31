import assert from "node:assert/strict"
import test from "node:test"
import { playVisualizer, readVisualizerSource } from "./clip-player"

test("visualizer validates file size and format before browser decoding", async () => {
  const size = 80 * 1024 ** 2 + 1
  await assert.rejects(readVisualizerSource({ name: "test.MP3", size } as File), /80 МБ/)
  await assert.rejects(readVisualizerSource({ name: "test.wav", size: 0 } as File), /непустой/)
  await assert.rejects(readVisualizerSource({ name: "test.txt", size: 100 } as File), /аудиофайл/)
})

test("preview resumes inside the selection, export starts at its first frame and releases tracks", async t => {
  const scheduled: number[][] = [], draws: number[] = [], progress: number[] = []
  let closed = 0, stopped = 0
  const track = { stop: () => { stopped++ } }
  const canvas = {
    captureStream: () => {
      assert.equal(draws.at(-1), 0)
      return { getVideoTracks: () => [track] }
    },
  } as unknown as HTMLCanvasElement
  let mp4 = false
  const browser = {
    window: { setTimeout, clearTimeout },
    document: new EventTarget(),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: class {
      currentTime = 5
      sampleRate = 48000
      createBuffer(channels: number, length: number, rate: number) {
        assert.deepEqual([channels, length, rate], [1, 5760, 48000])
        return {}
      }
      resume() {}
      close() { closed++ }
      createMediaStreamDestination() { return { stream: { getAudioTracks: () => [track] } } }
      createBufferSource() {
        return {
          connect() {}, disconnect() {},
          onended: null as null | (() => void),
          start(...args: number[]) { scheduled.push(args); queueMicrotask(() => this.onended?.()) },
        }
      }
    },
    MediaStream: class {},
    MediaRecorder: class {
      static isTypeSupported(type: string) { return type === (mp4 ? "video/mp4" : "video/webm") }
      mimeType = mp4 ? "video/mp4" : "video/webm"
      state = "inactive"
      ondataavailable(_event: { data: Blob }) {}
      onstop() {}
      start() { this.state = "recording" }
      stop() {
        this.state = "inactive"
        this.ondataavailable({ data: new Blob(["frame"]) })
        this.onstop()
      }
    },
  }
  for (const [key, value] of Object.entries(browser)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, key, saved)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  const options = {
    canvas, buffer: { duration: 600 } as AudioBuffer, start: 15, length: 585, seek: 38,
    record: false, signal: new AbortController().signal,
    draw: (at: number) => draws.push(at), onProgress: (at: number) => progress.push(at),
  }
  assert.equal(await playVisualizer(options), null)
  const output = await playVisualizer({ ...options, record: true })
  assert.equal(output?.type, "video/webm")
  assert.equal(output?.size, 5)
  assert.deepEqual(scheduled, [[5, 53, 547], [5, 15, 585]])
  assert.deepEqual(progress, [38, 0])
  assert.deepEqual(draws, progress)
  await assert.rejects(playVisualizer({ ...options, length: 586 }), /пределах записи/)
  assert.equal(await playVisualizer({ ...options, signal: AbortSignal.abort() }), null)
  assert.equal(closed, 2)
  assert.equal(stopped, 2)
  mp4 = true
  const aac = await playVisualizer({ ...options, length: 2, record: true })
  assert.equal(aac?.type, "video/mp4")
  // Only the two selected seconds play. A separate silent source runs after them.
  assert.deepEqual(scheduled.slice(-2), [[7], [5, 15, 2]])
  assert.equal(closed, 3)
  assert.equal(stopped, 4)
})
