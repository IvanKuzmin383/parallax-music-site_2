import type { CabinetUser } from "../cabinet-users"

/** Формы размещения и клипа не запрашивают контакт у артиста. */
export function getCatalogOrderContact(user: Pick<CabinetUser, "email" | "telegram">) {
  const contactTelegram = user.telegram?.trim() || undefined
  return {
    contactEmail: user.email,
    contactTelegram,
    contactType: contactTelegram ? "telegram" : "email",
    contactValue: contactTelegram || user.email,
  }
}
