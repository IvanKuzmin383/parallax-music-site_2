import { summarizeGenres, type GenreResult, type GenreSample, type Observation } from "./music-genre"
import { createClassifier } from "./yamnet"

export type GenreMessage = { done: number } | { result: GenreResult } | { error: true }
self.onmessage = async ({ data }: MessageEvent<GenreSample[]>) => {
  try {
    const response = await fetch("/genre/yamnet-v1.bin", { cache: "force-cache" })
    if (!response.ok) throw new Error()
    const predict = createClassifier(await response.arrayBuffer())
    const observations: Observation[] = []
    for (const { time, samples } of data) {
      observations.push({ time, scores: predict(samples) })
      self.postMessage({ done: observations.length } satisfies GenreMessage)
    }
    self.postMessage({ result: summarizeGenres(observations) } satisfies GenreMessage)
  } catch {
    self.postMessage({ error: true } satisfies GenreMessage)
  }
}
