export const RELEASE_STAGES = [
  { id: "on_moderation", label: "На модерации" },
  { id: "sent_to_platforms", label: "Отправлен агрегатору" },
  { id: "approved_by_platforms", label: "Отправлен на площадки" },
  { id: "released", label: "Выпущен" },
] as const

export type ReleaseStageDates = Partial<Record<(typeof RELEASE_STAGES)[number]["id"], string>>
