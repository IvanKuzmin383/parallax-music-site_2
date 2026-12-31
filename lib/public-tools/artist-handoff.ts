import { normalizeArtistInput } from "./artist-names"

const key = "parallax.tools.artist-name"
type NameTransfer = { name: string; expires: number }

export function keepArtistName(value: string) {
  const name = normalizeArtistInput(value)
  if (!name || name.length > 100) return false
  try {
    sessionStorage.setItem(key, JSON.stringify({ name, expires: Date.now() + 30 * 60_000 }))
    return true
  } catch { return false }
}

export function clearArtistName() {
  try { sessionStorage.removeItem(key) } catch { /* Storage is optional. */ }
}

export function readArtistName(): NameTransfer | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? "null")
    if (data && Number.isFinite(data.expires) && data.expires > Date.now() &&
      typeof data.name === "string" && data.name.length <= 100 && data.name &&
      normalizeArtistInput(data.name) === data.name) return { name: data.name, expires: data.expires }
  } catch { /* Ignore invalid data and blocked storage. */ }
  clearArtistName()
  return null
}
