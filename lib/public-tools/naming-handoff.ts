import { normalizeArtistInput } from "./artist-names"

export type NamingKind = "artist" | "song"

// Only pass the selected result. Draft words and other suggestions stay on the page.
const key = (kind: NamingKind) => "parallax.tools.naming." + kind

export function validChoice(kind: NamingKind, value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= (kind === "artist" ? 90 : 100)
    && value === normalizeArtistInput(value)
}

export function keepNamingChoice(kind: NamingKind, value: string) {
  if (!validChoice(kind, value)) return false
  try {
    sessionStorage.setItem(key(kind), JSON.stringify({ value, expires: Date.now() + 30 * 60_000 }))
    return true
  } catch { return false }
}

export function clearNamingChoice(kind: NamingKind) {
  try { sessionStorage.removeItem(key(kind)) } catch { /* Optional browser storage. */ }
}

export function readNamingChoice(kind: NamingKind): string {
  try {
    const data = JSON.parse(sessionStorage.getItem(key(kind)) ?? "null")
    if (Number.isFinite(data?.expires) && data.expires > Date.now() && validChoice(kind, data.value)) return data.value
  } catch { /* Expired, corrupt or inaccessible storage. */ }
  clearNamingChoice(kind)
  return ""
}
