export const stageConversionsEnabled = /^https:\/\/(www\.)?radioy\.ru\/?$/.test(
  process.env.NEXT_PUBLIC_SITE_URL ?? ""
)

export const milestones = {
  submitted: "Анкета отправлена",
  verified: "Верификация одобрена",
  moderation: "Первый релиз отправлен на модерацию",
}

export type Milestone = keyof typeof milestones

export const clientIdPattern = /^\d{1,32}$/
export const clickIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/

export function saveStageIdentifiers(
  counter: string,
  click: string | null,
  ym?: (id: number, action: "getClientID", callback: (id: string) => void) => void,
) {
  function remember(key: string, value: string) {
    try {
      document.cookie = `pm_${key}_${counter}=${value}; Path=/api; Max-Age=1814400; SameSite=Lax; Secure`
    } catch {
      // Браузер может блокировать запись cookie.
    }
  }
  if (click && clickIdPattern.test(click)) remember("yclid", click)
  try {
    ym?.(Number(counter), "getClientID", id => {
      if (clientIdPattern.test(id)) remember("client", id)
    })
  } catch {
    // При блокировке счётчика для привязки остаётся идентификатор клика.
  }
}
