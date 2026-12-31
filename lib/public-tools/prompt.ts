import { AI_TRACKS_LIMITS } from "@/lib/ai-tracks-config"

export const promptExamples = [
  { genre: "Инди-поп", mood: "Светлая грусть", bpm: "92", instruments: "Акустическая гитара, мягкий бас, щётки", voice: "Женский", language: "Русский", structure: "Куплет, припев, куплет, бридж и финальный припев", theme: "Возвращение в родной город первым утренним поездом" },
  { genre: "Синтвейв", mood: "Энергичное", bpm: "124", instruments: "Аналоговые синтезаторы, пульсирующий бас, драм-машина", voice: "Без вокала", language: "Русский", structure: "Интро, нарастание, дроп, брейк и аутро", theme: "Ночной город после дождя" },
  { genre: "Хип-хоп", mood: "Спокойное", bpm: "86", instruments: "Электропиано, контрабас, сухой снейр", voice: "Речитатив", language: "Английский", structure: "Два куплета и короткий повторяющийся хук", theme: "Новые привычки после переезда" },
]

export type PromptFields = typeof promptExamples[number]
export function buildPrompt(fields: PromptFields) {
  const instrumental = fields.voice === "Без вокала"
  return [
    [fields.genre.trim(), fields.mood.trim(), fields.bpm && fields.bpm + " BPM"].filter(Boolean).join(", "),
    fields.instruments.trim(),
    instrumental ? "Инструментальная композиция без вокала" : "Вокал - " + fields.voice.toLowerCase() + ", язык - " + fields.language.toLowerCase(),
    fields.structure.trim(),
    fields.theme.trim(),
  ].filter(Boolean).map((text) => /[.!?]$/.test(text) ? text : text + ".").join(" ")
}

const key = "parallax.tools.prompt"
export type PromptTransfer = { idea: string; instrumental: boolean; expires: number }
export function savePrompt(idea: string, instrumental: boolean) {
  if (!idea.trim() || idea.length > AI_TRACKS_LIMITS.ideaMax) return false
  try {
    sessionStorage.setItem(key, JSON.stringify({ idea, instrumental, expires: Date.now() + 30 * 60 * 1000 }))
    return true
  } catch {
    return false
  }
}

export function forgetPrompt() {
  try { sessionStorage.removeItem(key) } catch { /* Storage may be disabled. */ }
}

export function pendingPrompt(): PromptTransfer | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? "null")
    if (typeof data?.idea === "string" && data.idea.trim() && data.idea.length <= AI_TRACKS_LIMITS.ideaMax
      && typeof data.instrumental === "boolean" && Number.isFinite(data.expires) && data.expires > Date.now()) return data
  } catch { /* Ignore malformed data. */ }
  forgetPrompt()
  return null
}
