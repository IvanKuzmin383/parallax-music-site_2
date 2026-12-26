import { pickRecorderMime } from "@/lib/story-video-export"
import { STORY_VIDEO_FPS } from "@/lib/story-video-theme"
import { audioDuration } from "./audio-editor-duration"
import { analyseClip, type ClipAnalysis, type ClipScene } from "./clip-analysis"
import { drawClip, type ClipDesign } from "./clip-scenes"

export type ClipSource = { buffer: AudioBuffer; analysis: ClipAnalysis; name: string }
export const maxVideoSeconds = 300

function checkDuration(duration: number) {
  if (duration < 1 || duration > 600) throw new Error("Выберите запись длиной от 1 секунды до 10 минут.")
}

export async function readClipSource(file: File): Promise<ClipSource> {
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
  return { buffer, name: file.name, analysis: analyseClip(buffer) }
}

export function clipExtension() {
  if (typeof HTMLCanvasElement === "undefined" || !HTMLCanvasElement.prototype.captureStream) return ""
  const format = pickRecorderMime()
  return format.mimeType ? format.ext : ""
}

type PlayOptions = {
  source: ClipSource
  canvas: HTMLCanvasElement
  design: ClipDesign
  scenes: ClipScene[]
  record: boolean
  seek: number
  signal: AbortSignal
  onProgress: (seconds: number) => void
}

export async function playClip({
  source, canvas, design, scenes, record, seek, signal, onProgress,
}: PlayOptions): Promise<Blob | null> {
  const audio = new AudioContext()
  const node = audio.createBufferSource()
  node.buffer = source.buffer
  const tracks: MediaStreamTrack[] = []
  let recorder: MediaRecorder | undefined
  let frame = 0
  let cancel: () => void = () => {}
  let visibility: () => void = () => {}
  let timeout = 0
  try {
    await audio.resume()
    if (signal.aborted) return null
    if (record) {
      const format = pickRecorderMime()
      if (!format.mimeType || !canvas.captureStream) throw new Error("Этот браузер не поддерживает запись клипа.")
      const output = audio.createMediaStreamDestination()
      node.connect(output)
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
      const start = record ? 0 : seek
      const length = design.length - start
      const clock = audio.currentTime
      let previous = -1
      let previousUpdate = -1
      const render = () => {
        const now = Math.min(design.length, start + audio.currentTime - clock)
        try {
          if (now - previous >= 0.95 / STORY_VIDEO_FPS) {
            drawClip(canvas, design, source.analysis, scenes, now)
            previous = now
          }
          if (now - previousUpdate >= 0.1) {
            onProgress(now)
            previousUpdate = now
          }
          if (now < design.length) frame = requestAnimationFrame(render)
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
      timeout = window.setTimeout(() => reject(new Error("Браузер прервал обработку. Попробуйте сократить фрагмент.")), length * 1000 + 10000)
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
      node.onended = () => {
        if (recorder && recorder.state !== "inactive") recorder.stop()
        else if (!recorder) resolve(null)
      }
      node.start(0, design.start + start, length)
      render()
    })
  } finally {
    cancelAnimationFrame(frame)
    window.clearTimeout(timeout)
    document.removeEventListener("visibilitychange", visibility)
    signal.removeEventListener("abort", cancel)
    node.onended = null
    node.disconnect()
    if (recorder && recorder.state !== "inactive") recorder.stop()
    tracks.forEach(track => track.stop())
    void audio.close()
  }
}
