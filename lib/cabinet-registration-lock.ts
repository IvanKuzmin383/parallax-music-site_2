import type { PoolClient } from "pg"
import { clientQuery } from "./database"

/** До регистрации ещё нет строки кабинета для FOR UPDATE. Тот же ключ у отложенных оплат. */
export async function lockCabinetRegistration(client: PoolClient, email: string) {
  await clientQuery(client, "SELECT pg_advisory_xact_lock(706155, hashtext(?))", [email.trim().toLowerCase()])
}
