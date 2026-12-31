// Internally use centiseconds throughout, including when nudging a cue multiple times.
export const maxLrcLength = 100_000
export const maxLrcRows = 1_000

export type LrcRow = { time: string; text: string }
export type LrcSong = { metadata: string[]; rows: LrcRow[] }

const two = (n: number) => String(n).padStart(2, "0")

export function stamp(ticks: number) {
  return two(Math.floor(ticks / 6000)) + ":" + two(Math.floor(ticks / 100) % 60) + "." + two(ticks % 100)
}

export function readStamp(value: string) {
  const match = /^(\d{1,4}):([0-5]?\d)(?:[.,:](\d{1,3}))?$/.exec(value.trim())
  if (!match) return null
  const ms = Number((match[3] ?? "").padEnd(3, "0"))
  const ticks = Number(match[1]) * 6000 + Number(match[2]) * 100 + Math.round(ms / 10)
  return ticks < 60000000 ? ticks : null
}

export function parseLrc(value: string): LrcSong {
  if (value.length > maxLrcLength) throw new Error("Сократите текст до 100 000 знаков.")
  if (/[\0\uFFFD]/.test(value)) throw new Error("Сохраните текст в кодировке UTF-8 и повторите импорт.")
  const metadata: string[] = []
  const rows: LrcRow[] = []
  let offset = 0, repeated = false, expanded = 0
  for (const [index, raw] of value.split(/\r\n?|\n/).entries()) {
    let line = raw.trim()
    if (!line) continue
    const invalid = () => new Error("Проверьте метку в строке " + (index + 1) + ". Пример формата [00:12.34].")
    if (/^\[offset:/i.test(line)) {
      const match = /^\[offset:\s*([+-]?\d{1,8})\s*\]$/i.exec(line)
      if (!match) throw invalid()
      offset = Math.round(Number(match[1]) / 10)
      continue
    }
    if (/^\[[a-z][\w-]*:[^\]]*\]$/i.test(line)) {
      metadata.push(line)
      continue
    }
    if (/<\d+:\d+[^>]*>/.test(line)) {
      throw new Error("Для построчной разметки удалите метки отдельных слов в угловых скобках.")
    }
    const starts: number[] = []
    while (/^\[\d+:/.test(line)) {
      const end = line.indexOf("]")
      if (end < 0) throw invalid()
      const ticks = readStamp(line.slice(1, end))
      if (ticks === null) throw invalid()
      starts.push(ticks)
      line = line.slice(end + 1).trimStart()
    }
    if (starts.length > 1) repeated = true
    if (!starts.length) starts.push(-1)
    expanded += (line.length + 14) * starts.length
    if (rows.length + starts.length > maxLrcRows || expanded > maxLrcLength) {
      throw new Error("После развёртывания повторов должно остаться до 1 000 строк и 100 000 знаков.")
    }
    for (const ticks of starts) rows.push({ time: ticks < 0 ? "" : stamp(ticks), text: line })
  }
  if (!rows.some(row => row.text)) throw new Error("Добавьте хотя бы одну строку со словами песни.")
  // Fold a standard positive advance into timestamps, so the player and saved file agree.
  if (offset) {
    for (const row of rows) {
      const ticks = readStamp(row.time)
      if (ticks === null) continue
      row.time = stamp(Math.max(0, ticks - offset))
    }
  }
  if (repeated) {
    if (rows.some(row => !row.time)) throw new Error("Для импорта повторов добавьте время ко всем строкам или оставьте по одной метке.")
    rows.sort((a, b) => readStamp(a.time)! - readStamp(b.time)!)
  }
  return { metadata, rows }
}

export function lrcText(song: LrcSong) {
  const lines = song.rows.map(row => {
    const ticks = readStamp(row.time)
    const time = ticks === null ? row.time : stamp(ticks)
    return (time ? "[" + time + "]" : "") + row.text.trim()
  })
  return [...song.metadata, ...lines].join("\n") + "\n"
}

export function inspectLrc(rows: LrcRow[], duration?: number) {
  const times = rows.map(row => readStamp(row.time))
  let previous = -1
  const issues: string[] = times.map((ticks, i) => {
    if (ticks === null) return rows[i].time ? "Ожидается время вида 00:12.34" : "Укажите время"
    if (duration !== undefined && ticks >= duration * 100) return "Строка начинается за пределами записи"
    if (ticks <= previous) return "Метка должна быть позже предыдущей"
    previous = ticks
    if (/^\[\d+:|<\d+:\d+[^>]*>/.test(rows[i].text.trim())) return "Уберите метки из поля слов"
    return ""
  })
  if (rows.length && !rows.some(row => row.text.trim())) issues[0] = "Нужна хотя бы одна строка со словами"
  const first = issues.findIndex(Boolean)
  const ready = rows.length > 0 && first === -1
  const count = times.filter(n => n !== null).length
  return { times, issues, first, ready, count }
}

export function shiftRows(rows: LrcRow[], delta: number, only?: number, duration?: number) {
  const result = rows.slice()
  for (let i = 0; i < rows.length; i++) {
    if (only !== undefined && i !== only) continue
    const ticks = readStamp(rows[i].time)
    if (ticks === null) continue
    const next = ticks + delta
    if (next < 0 || next >= 60000000 || (duration !== undefined && next >= duration * 100)) return null
    result[i] = { ...rows[i], time: stamp(next) }
  }
  return result
}

export function activeLine(times: (number | null)[], ticks: number) {
  let index = -1, latest = -1
  for (let i = 0; i < times.length; i++) {
    const time = times[i]
    if (time !== null && time <= ticks && time > latest) {
      index = i
      latest = time
    }
  }
  return index
}
