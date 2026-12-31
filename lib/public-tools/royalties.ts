export type RoyaltyData = {
  mode: "report" | "estimate"
  amount: string
  rate: string
  plays: string
  fee: string
  afterFees: boolean
  shares: string[]
}

// Parse decimal input into integer units, including very small per-play rates.
function units(raw: string, digits: number) {
  const clean = raw.trim().replace(/(\d)[ \u00a0\u202f](?=\d{3}(?:\D|$))/g, "$1")
  if (!/^\d{1,12}(?:[.,]\d+)?$/.test(clean)) return null
  const [whole, fraction = ""] = clean.split(/[.,]/)
  if (fraction.length > digits) return null
  return BigInt(whole + fraction.padEnd(digits, "0"))
}

function rounded(value: bigint, divisor: number) {
  return (value + BigInt(divisor / 2)) / BigInt(divisor)
}

export function royalties(data: RoyaltyData) {
  const plays = units(data.plays, 0)
  const forecast = data.mode === "estimate"
  if (plays == null || (forecast && !plays)) return { error: "Укажите число прослушиваний" + (forecast ? " больше нуля." : " целым числом.") }
  const rate = units(data.rate, 8)
  const amount = units(data.amount, 2)
  if (forecast && rate == null) return { error: "Введите свою ставку за прослушивание, до 8 знаков после запятой." }
  if (!forecast && amount == null) return { error: "Укажите сумму из отчёта, до двух знаков после запятой." }
  const gross = forecast ? rounded(plays * rate!, 1_000_000) : amount!
  if (gross > BigInt(99999999999999)) return { error: "Слишком большая сумма. Выберите более короткий период." }
  const fee = data.afterFees ? BigInt(0) : units(data.fee, 2)
  if (fee == null || fee > 10000) return { error: "Укажите комиссию от 0 до 100% с точностью до сотых." }
  const deduction = rounded(gross * fee, 10000)
  const net = gross - deduction
  const weights: bigint[] = []
  for (const raw of data.shares) {
    const share = units(raw, 2)
    if (share == null || share > 10000) return { error: "Проверьте доли. Допустимо от 0 до 100% с точностью до сотых." }
    weights.push(share)
  }
  const sum = Number(weights.reduce((a, b) => a + b, BigInt(0)))
  if (sum !== 10000) return { error: "Сумма долей должна быть 100%. Сейчас " + String(sum / 100).replace(".", ",") + "%." }

  // Allocate the remaining cents to the largest fractional remainders.
  const parts = weights.map((share) => Number(net * share / BigInt(10000)))
  const order = weights.map((share, index) => ({ index, fraction: Number(net * share % BigInt(10000)) }))
    .sort((a, b) => b.fraction - a.fraction)
  const extra = Number(net) - parts.reduce((a, b) => a + b, 0)
  for (const item of order.slice(0, extra)) parts[item.index]++
  return {
    gross: Number(gross), deduction: Number(deduction), net: Number(net), parts,
    perPlay: forecast ? Number(rate) / 1e8 : plays ? Number(gross) / 100 / Number(plays) : null,
  }
}
