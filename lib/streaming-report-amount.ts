/** Значение в валюте отчёта. Нельзя брать только числовой префикс через parseFloat. */
export function parseReportAmount(input: string): number | null {
  const raw = input.trim().replace(/[\u00a0\u202f]/g, " ")
  // "1,234" может означать как 1234, так и 1 рубль с долями. Для такого
  // итога нужна ручная сверка. У числа 0,123 первая группа не может быть тысячами.
  if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(raw)) return null

  let normalized: string
  if (/^(?:\d+|[1-9]\d{0,2}(?: \d{3})+)(?:[.,]\d+)?$/.test(raw)) {
    normalized = raw.replaceAll(" ", "").replace(",", ".")
  } else if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(raw)) {
    normalized = raw.replaceAll(",", "")
  } else if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(raw)) {
    normalized = raw.replaceAll(".", "").replace(",", ".")
  } else {
    return null
  }
  const amount = Number(normalized)
  return isReportAmount(amount) ? amount : null
}

export function isReportAmount(amount: number): boolean {
  return amount >= 0 && Number.isSafeInteger(Math.round(amount * 100))
}

// Сохраняем точность исходной выгрузки до подготовки поля оплаты в рублях.
// Округление десятичной записи не теряет копейку на пограничных значениях.
export function reportPreviewRub(amount: number | null): string {
  if (amount === null || !isReportAmount(amount)) return ""
  return amount.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 2 })
}
