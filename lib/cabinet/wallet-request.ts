"use client"

// Сохраняем в пределах вкладки только отпечаток формы и случайный ключ.
// При потере ответа или перезагрузке тот же заказ отправляется с тем же ключом.
const pending = new Map<string, string>()
export async function walletRequest(url: string, init: RequestInit) {
  const form = init.body instanceof FormData ? init.body : null
  const fields = form ? Array.from(form.entries(), ([name, value]) => [
    name, typeof value === "string" ? value : [value.name, value.size, value.lastModified],
  ]) : JSON.parse(String(init.body))
  const bytes = new TextEncoder().encode(JSON.stringify([url, fields]))
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  const key = "wallet:" + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("")
  let requestId = pending.get(key)
  try { requestId ??= sessionStorage.getItem(key) ?? undefined } catch { /* запрет хранилища */ }
  requestId ??= crypto.randomUUID()
  pending.set(key, requestId)
  try { sessionStorage.setItem(key, requestId) } catch { /* ключ остаётся в памяти */ }
  if (form) form.set("requestId", requestId)
  const response = await fetch(url, {
    ...init,
    body: form ?? JSON.stringify({ ...fields, requestId }),
  })
  // Одних заголовков недостаточно: при обрыве JSON сохраняем ключ.
  if (response.ok || response.status === 400) {
    const result = await response.clone().json().catch(() => null)
    if ((result?.paid === true || (response.status === 400 && result?.error)) && pending.get(key) === requestId) {
      pending.delete(key)
      try {
        if (sessionStorage.getItem(key) === requestId) sessionStorage.removeItem(key)
      } catch { /* запрет хранилища */ }
    }
  }
  return response
}
