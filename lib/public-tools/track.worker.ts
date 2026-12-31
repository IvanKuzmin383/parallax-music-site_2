import { analyze, type Analysis } from "./track-analysis"

export type AnalysisMessage = { progress: number } | { result: Analysis } | { error: true }
self.onmessage = ({ data }: MessageEvent<{ channels: Float32Array<ArrayBuffer>[]; rate: number }>) => {
  try {
    const result = analyze(data.channels, data.rate, progress => self.postMessage({ progress } satisfies AnalysisMessage))
    self.postMessage({ result } satisfies AnalysisMessage)
  } catch {
    self.postMessage({ error: true } satisfies AnalysisMessage)
  }
}
