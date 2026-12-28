import { pickRecorderMime } from "@/lib/story-video-export"
import { STORY_VIDEO_FPS } from "@/lib/story-video-theme"
import { audioDuration } from "./audio-editor-duration"
import { analyseClip, type ClipAnalysis, type ClipScene } from "./clip-analysis"
import { drawClip, type ClipDesign } from "./clip-scenes"

export type VisualizerSource = { buffer: AudioBuffer; name: string }
export type ClipSource = VisualizerSource & { analysis: ClipAnalysis }
export const maxVideoSeconds = 300

function checkDuration(duration: number) {
  if (!Number.isFinite(duration) || duration < 1 || duration > 600) throw new Error("Выберите запись длиной от 1 секунды до 10 минут.")
}

export async function readVisualizerSource(file: File): Promise<VisualizerSource> {
  if (!file.size || !/\.(mp3|wav|flac|m4a|ogg)$/i.test(file.name)) {
    throw new Error("Выберите непустой аудиофайл в формате MP3, WAV, FLAC, M4A или Ogg.")
  }
  if (file.size > 80 * 1024 ** 2) throw new Error("Размер файла превышает 80 МБ.")
  if (typeof OfflineAudioContext === "undefined" || typeof AudioContext === "undefined") {
    throw new Error("Для обработки аудио откройте страницу в браузере с поддержкой Web Audio.")
  }

  // Длинная сжатая запись может занять гигабайты при декодировании.
  // Сначала проверяем метаданные, точную длину сверяем после чтения.
  const url = URL.createObjectURL(file)
  let duration: number
  try {
    duration = await audioDuration(url)
  } catch {
    throw new Error("Не удалось прочитать длительность аудио. Проверьте файл или выберите WAV либо MP3.")
  } finally {
    URL.revokeObjectURL(url)
  }
  if (Number.isFinite(duration) && duration > 601) checkDuration(duration)

  let buffer: AudioBuffer
  try {
    const decoder = new OfflineAudioContext(2, 1, 44100)
    buffer = await decoder.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error("Не удалось прочитать аудио. Проверьте файл или выберите WAV либо MP3.")
  }
  checkDuration(buffer.duration)
  if (buffer.numberOfChannels > 2) throw new Error("Используйте моно или стерео.")
  return { buffer, name: file.name }
}

export async function readClipSource(file: File): Promise<ClipSource> {
  const source = await readVisualizerSource(file)
  return { ...source, analysis: analyseClip(source.buffer) }
}

export function clipExtension() {
  if (typeof HTMLCanvasElement === "undefined" || !HTMLCanvasElement.prototype.captureStream) return ""
  const format = pickRecorderMime()
  return format.mimeType ? format.ext : ""
}

type PlayOptions = {
  canvas: HTMLCanvasElement
  record: boolean
  seek: number
  signal: AbortSignal
  onProgress: (seconds: number) => void
}

export function playClip({
  source, design, scenes, ...options
}: PlayOptions & { source: ClipSource; design: ClipDesign; scenes: ClipScene[] }): Promise<Blob | null> {
  return playVisualizer({
    ...options, buffer: source.buffer, start: design.start, length: design.length,
    draw: time => drawClip(options.canvas, design, source.analysis, scenes, time),
  })
}

// start belongs to the source recording. The cursor and both callbacks are
// relative to the selected segment, including when a preview is resumed.
export async function playVisualizer({
  canvas, buffer, start, length, record, seek, signal, onProgress, draw,
}: PlayOptions & {
  buffer: AudioBuffer
  start: number
  length: number
  draw: (time: number) => void
}): Promise<Blob | null> {
  if (signal.aborted) return null
  if (!Number.isFinite(start + length) || start < 0 || length <= 0 || start + length > buffer.duration + 1e-8) {
    throw new Error("Выберите фрагмент в пределах записи.")
  }
  const offset = !record && seek > 0 && seek < length ? seek : 0
  const remaining = length - offset
  const audio = new AudioContext()
  const node = audio.createBufferSource()
  node.buffer = buffer
  const tracks: MediaStreamTrack[] = []
  let recorder: MediaRecorder | undefined
  let frame = 0
  let cancel: () => void = () => {}
  let visibility: () => void = () => {}
  let timeout = 0
  let tail: AudioBufferSourceNode | undefined
  try {
    await audio.resume()
    if (signal.aborted) return null
    // Prime the canvas before captureStream sees a stale preview cursor.
    draw(offset)
    if (signal.aborted) return null
    if (record) {
      const format = pickRecorderMime()
      if (!format.mimeType || !canvas.captureStream) throw new Error("Этот браузер не поддерживает запись клипа.")
      const output = audio.createMediaStreamDestination()
      node.connect(output)
      // MP4's AAC encoder buffers several packets. Supply silence after the
      // selection so that flushing it never clips the last syllable or
      // includes samples from the next part of the track.
      if (format.ext === "mp4") {
        tail = audio.createBufferSource()
        tail.buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * .12), audio.sampleRate)
        tail.connect(output)
      }
      tracks.push(...output.stream.getAudioTracks(), ...canvas.captureStream(STORY_VIDEO_FPS).getVideoTracks())
      recorder = new MediaRecorder(new MediaStream(tracks), {
        mimeType: format.mimeType,
        videoBitsPerSecond: 4_500_000,
        audioBitsPerSecond: 192_000,
      })
    } else {
      node.connect(audio.destination)
    }

    return await new Promise<Blob | null>((resolve, reject) => {
      const chunks: Blob[] = []
      let clock: number
      let previous = offset
      let previousUpdate = -1
      const render = () => {
        const now = Math.min(length, offset + (audio.currentTime - clock))
        try {
          if (now - previous >= 0.95 / STORY_VIDEO_FPS) {
            draw(now)
            previous = now
          }
          if (now - previousUpdate >= 0.1) {
            onProgress(now)
            previousUpdate = now
          }
          if (now < length) frame = requestAnimationFrame(render)
        } catch (error) {
          reject(error)
        }
      }
      cancel = () => resolve(null)
      visibility = () => {
        if (document.hidden) reject(new Error("Вкладка была скрыта. Запустите клип заново и оставьте её открытой."))
      }
      signal.addEventListener("abort", cancel, { once: true })
      document.addEventListener("visibilitychange", visibility)
      timeout = window.setTimeout(() => reject(new Error("Браузер прервал обработку. Попробуйте сократить фрагмент.")), remaining * 1000 + 10000)
      if (recorder) {
        const mime = recorder.mimeType
        recorder.onerror = () => reject(new Error("Браузер прервал запись. Попробуйте другой браузер."))
        recorder.ondataavailable = event => {
          if (event.data.size) chunks.push(event.data)
        }
        recorder.onstop = () => {
          if (chunks.length) resolve(new Blob(chunks, { type: mime }))
          else reject(new Error("Браузер не записал видео. Попробуйте другой браузер."))
        }
        recorder.start(500)
      }
      const last = tail ?? node
      last.onended = () => {
        if (!recorder) return resolve(null)
        if (recorder.state !== "inactive") recorder.stop()
      }
      clock = audio.currentTime
      tail?.start(clock + remaining)
      node.start(clock, start + offset, remaining)
      render()
    })
  } finally {
    cancelAnimationFrame(frame)
    window.clearTimeout(timeout)
    if (tail) {
      tail.onended = null
      tail.disconnect()
    }
    document.removeEventListener("visibilitychange", visibility)
    signal.removeEventListener("abort", cancel)
    node.onended = null
    node.disconnect()
    if (recorder && recorder.state !== "inactive") recorder.stop()
    tracks.forEach(track => track.stop())
    void audio.close()
  }
}
