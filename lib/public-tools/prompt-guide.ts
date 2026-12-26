import type { Outputs, Song } from "./prompt-arrangement"
import { instrumentNames, phrase, singers, styles } from "./prompt-palette"

const families: [string[], string[]][] = [
  [["Инди-поп", "Дрим-поп", "Арт-поп"], ["Электрогитара", "Электропиано", "Пэд", "Бас-гитара", "Бубен"]],
  [["Синтвейв", "Синти-поп", "Транс"], ["Арпеджиатор", "Лид", "Драм-машина", "Пульсирующий бас", "Пэд"]],
  [["Диско", "Диско-фанк"], ["Клавинет", "Бас-гитара", "Хлопки", "Электрогитара", "Тромбон"]],
  [["Хип-хоп", "Трип-хоп", "Лоу-фай"], ["Сэмплер", "Брейк", "Электропиано", "Саб", "Вибрафон"]],
  [["Дрилл", "Трэп", "Фонк"], ["808", "Хэты", "Сухой снейр", "Бочка", "Щипковый синт"]],
  [["Соул", "Неосоул", "R&B", "Блюз"], ["Орган", "Бас-гитара", "Электропиано", "Живые барабаны", "Электрогитара"]],
  [["Джаз", "Босанова"], ["Контрабас", "Щётки", "Саксофон", "Нейлоновая гитара", "Рояль"]],
  [["Регги", "Афробитс", "Реггетон"], ["Шейкер", "Конги", "Бас-гитара", "Электрогитара", "Орган"]],
  [["Инди-рок", "Поп-панк", "Гранж", "Прогрессив-метал", "Хард-рок"], ["Перегруженная гитара", "Бас-гитара", "Живые барабаны", "Том-томы", "Электрогитара"]],
  [["Построк", "Шугейз", "Эмбиент"], ["Электрогитара", "Пэд", "Терменвокс", "Виолончель", "Том-томы"]],
  [["Фолк", "Кантри", "Шансон"], ["Акустическая гитара", "Мандолина", "Губная гармоника", "Аккордеон", "Банджо"]],
  [["Киномузыка", "Неоклассика", "Эстрада"], ["Рояль", "Струнный квартет", "Валторна", "Арфа", "Флейта"]],
  [["Дип-хаус", "Гараж", "Техно", "Хардстайл"], ["Бочка", "Хэты", "Драм-машина", "Пульсирующий бас", "Пэд"]],
  [["Драм-н-бейс", "Брейкбит", "Дабстеп"], ["Риз", "Брейк", "Саб", "Сухой снейр", "Сэмплер"]],
]

export function recommendations(song: Song) {
  const clean = (s: string) => s.trim().toLowerCase()
  const used = new Set(song.band.map(item => clean(item.name)))
  const result = []
  for (const raw of [song.genre, song.blend]) {
    const genre = Object.keys(styles).find(key => [clean(key), clean(styles[key])].includes(clean(raw)))
    if (!genre) continue
    const family = families.find(([members]) => members.includes(genre))
    const picks = family?.[1].filter(item => !used.has(clean(item))) ?? []
    if (picks.length) result.push({ genre, picks })
    picks.forEach(item => used.add(clean(item)))
  }
  return result
}

// Only annotate terms that are actually present, including after a manual edit.
export function promptGuide(song: Song, output: Outputs) {
  const terms = output.style.toLowerCase().split(",").map(token => token.trim())
  const core: string[] = []
  const wishes: string[] = []
  if (song.genre.trim() && terms.includes(phrase(styles, song.genre).toLowerCase())) core.push(song.genre)
  if (terms.includes(phrase(singers, song.voice).toLowerCase())) core.push(song.voice)
  for (const part of song.band) {
    const name = phrase(instrumentNames, part.name).toLowerCase()
    if (terms.some(term => term === name || term.startsWith(name + " "))) core.push(part.name)
  }
  const tempo = terms.find(term => /^\d+(\.\d+)? bpm$/.test(term))
  if (tempo) wishes.push(tempo.toUpperCase())
  if (song.key && terms.includes(song.key.toLowerCase())) wishes.push(song.key)
  if (terms.includes("3/4 time")) wishes.push("Размер 3/4")
  if (/\d+ bars?\b/i.test(output.lyrics)) wishes.push("Длина частей")
  if (output.lyrics.includes(" | ") && /\| [^|\]\n]+ \|/.test(output.lyrics)) wishes.push("Нюансы исполнения в частях")
  if (output.exclude.trim()) wishes.push("Исключения")
  const lines = output.lyrics.replace(/\[[^\]\n]*\]/g, "").split("\n").map(line => line.trim()).filter(Boolean)
  const tips: string[] = []
  if (terms.includes("instrumental")) {
    tips.push(lines.length ? "В Lyrics есть текст, хотя выбран инструментальный стиль. Проверьте, нужны ли строки." :
      "Для инструментальной версии оставьте разметку частей и добавьте солирующий инструмент в нужный фрагмент.")
  } else {
    if (lines.some(line => line.length > 70)) tips.push("Есть строки длиннее 70 знаков. Попробуйте разнести фразу по смысловым паузам и проверьте, где удобно брать дыхание.")
    if (terms.includes("vocal duet")) tips.push("Разведите реплики по куплетам. Для двух голосов оставьте общий припев и одинаковую последнюю строку.")
    if (terms.some(term => term.includes("rap ") || term.includes("double-time"))) tips.push("Проговорите куплет под счёт. Перенесите ударные слоги на сильные доли и разбейте длинные фразы на пары строк.")
    if (terms.some(term => term.includes("whisper") || term.includes("breathy"))) tips.push("Для тихой подачи сократите фразы. Оставьте паузы между строками и уберите скопления согласных.")
    if (terms.some(term => term.includes("legato") || term.includes("sustain"))) tips.push("Проверьте окончания длинных нот. Гласную на ударном слоге легче тянуть, чем цепочку согласных.")
    if (!tips.length) tips.push("Запишите по одной фразе на строку. Проговорите куплеты вслух и сопоставьте число ударений в одинаковых местах.")
    if (!lines.length) tips.push("Во вкладке «Части» введите свои слова для каждого куплета. Дублируйте припев вместе с текстом.")
  }
  return { core, wishes, tips }
}
