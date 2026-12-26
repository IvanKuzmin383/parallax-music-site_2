import {
  arrangementTags, backing, deliveries, dynamics, events, excludes, instrumentNames, languages, moods, parts,
  phrasing, production, roles, singers, styles, timbres, type Palette,
} from "./prompt-palette"

// Musical phrases rather than transliteration. A partial match is unsafe for
// instructions like "do not add drums", so callers keep the whole unknown cue.
const expressions: Palette = {
  "Возвращение в родной город первым утренним поездом": "returning to your hometown on the first morning train",
  "Ночной город после дождя": "the city at night after the rain",
  "Новые привычки после переезда": "new routines after moving to a new place",
  "Утро у моря после долгой поездки": "a morning by the sea after a long journey",
  "Решение больше не откладывать жизнь": "deciding to stop putting life on hold",
  "Старые семейные фотографии": "old family photographs",
  "песня о любви": "a love song", "песня про любовь": "a love song", "о любви": "about love",
  "о расставании": "about a breakup", "о первой любви": "about first love", "первая любовь": "first love",
  "безответная любовь": "unrequited love", "возвращение домой": "coming home", "дорога домой": "the road home",
  "поездка по ночному городу": "a drive through the city at night", "ночной город": "the city at night",
  "после дождя": "after the rain", "у моря": "by the sea", "летняя ночь": "summer night",
  "город": "city", "море": "sea", "лето": "summer", "осень": "autumn", "зима": "winter", "весна": "spring",
  "любовь": "love", "расставание": "breakup", "расставании": "a breakup", "разлука": "separation",
  "свобода": "freedom", "одиночество": "loneliness", "надежда": "hope", "воспоминания": "memories",
  "песня": "a song", "про": "about", "о": "about", "об": "about", "ночь": "night", "закат": "sunset", "рассвет": "sunrise",

  "поп": "pop", "поп музыка": "pop", "рок": "rock", "поп рок": "pop rock", "русский рок": "Russian rock",
  "русский поп": "Russian pop", "русский рэп": "Russian rap", "мелодичный рэп": "melodic rap", "хип хоп": "hip hop",
  "рэп": "rap", "рэп рок": "rap rock", "метал": "metal", "альтернативный рок": "alternative rock",
  "альтернатива": "alternative", "баллада": "ballad", "рок баллада": "rock ballad", "фанк": "funk",
  "хаус": "house", "электроника": "electronic music", "электро": "electro", "танцевальная музыка": "dance music",
  "классика": "classical", "классическая музыка": "classical music", "оркестр": "orchestra", "с оркестром": "with orchestra",
  "инди": "indie", "синтпоп": "synth pop", "днб": "drum and bass", "драм энд бейс": "drum and bass",
  "чилаут": "chillout", "чилл": "chill", "лоуфай": "lo-fi", "ло фай": "lo-fi", "панк": "punk",
  "печаль": "sorrow", "грусть": "sadness", "грустное": "sad", "грустный": "sad", "грустная": "sad",
  "лирическое": "lyrical", "меланхолия": "melancholy", "меланхоличное": "melancholic", "меланхоличный": "melancholic",
  "веселое": "cheerful", "веселый": "cheerful", "радостное": "joyful", "радость": "joy",
  "романтичное": "romantic", "романтическое": "romantic", "романтика": "romance", "спокойный": "calm",
  "эпичное": "epic", "эпический": "epic", "атмосферное": "atmospheric", "атмосферный": "atmospheric",
  "драматичное": "dramatic", "эмоциональное": "emotional", "мрачное": "dark", "мрачный": "dark",
  "темный": "dark", "светлое": "bright", "светлый": "bright", "агрессивное": "aggressive", "агрессивный": "aggressive",
  "энергичный": "energetic", "драйв": "high energy", "драйвовое": "energetic", "медленный": "slow", "быстрый": "fast",

  "гитара": "guitar", "гитарное соло": "guitar solo", "соло гитары": "guitar solo", "соло гитара": "lead guitar",
  "ритм гитара": "rhythm guitar", "акустика": "acoustic guitar", "электро гитара": "electric guitar",
  "гитара с перегрузом": "overdriven guitar", "бой": "strumming", "перебор": "fingerpicking",
  "бас": "bass", "плотный бас": "tight bass", "глубокий бас": "deep bass", "бас гитара": "bass guitar",
  "пианино": "piano", "фортепиано": "piano", "фортепьяно": "piano", "рояль": "grand piano",
  "струнные": "strings", "скрипки": "violins", "синт": "synth", "синтезатор": "synth",
  "ударные": "drums", "перкуссия": "percussion", "барабаны": "drums", "малый барабан": "snare drum",
  "глубокая бочка": "deep kick", "снейр": "snare", "хай хэт": "hi-hat", "тарелки": "cymbals",
  "балалайка": "balalaika", "гусли": "gusli", "баян": "bayan accordion", "дудук": "duduk", "ситар": "sitar",
  "ханг": "handpan", "хэндпан": "handpan", "орган": "organ", "гармонь": "button accordion",
  "духовые": "brass", "колокола": "bells", "оркестровые": "orchestral", "оркестровый": "orchestral",
  "теплый": "warm", "теплое": "warm", "теплая": "warm", "мощный": "powerful", "мощная": "powerful",
  "мягкая": "soft", "мягкий": "soft", "мягкое": "soft", "нежный": "gentle", "тихий": "quiet",
  "громкий": "loud", "плотный": "dense", "живой": "live", "живые": "live", "чистый": "clean",
  "тихо": "softly", "громко": "loudly", "плавно": "smoothly", "резко": "abruptly", "мягко": "softly",
  "постепенно": "gradually", "нежно": "gently", "медленно": "slowly", "быстро": "quickly",

  "женский голос": "female voice", "мужской голос": "male voice", "женский вокал": "female vocals",
  "мужской вокал": "male vocals", "вокал": "vocals", "голос": "voice", "голоса": "voices", "женский хор": "female choir",
  "мужской хор": "male choir", "детский хор": "children's choir", "вокал шепотом": "whispered vocals",
  "шепотом": "whispered", "с хрипотцой": "raspy", "в два голоса": "two-part harmony",
  "на русском": "in Russian", "на английском": "in English", "петь": "sing", "поет": "sings", "поют": "sing",
  "без слов": "wordless", "без автотюна": "no autotune", "бэки": "backing vocals", "автотюн": "autotune",
  "крик": "screaming", "дисторшн": "distortion", "реверб": "reverb", "дилей": "delay", "шум": "noise",
  "шумы": "noise", "шум дождя": "rain ambience", "шум моря": "ocean ambience", "шум винила": "vinyl crackle",
  "акцент": "accent", "ритм": "rhythm", "бит": "beat", "переход": "transition", "припев": "chorus",
  "в припеве": "in the chorus", "в куплете": "in the verse", "в куплетах": "in the verses",
  "на припеве": "in the chorus", "перед припевом": "before the chorus", "после припева": "after the chorus",
  "в конце": "at the end", "в начале": "at the beginning", "в финале": "in the finale", "в бридже": "in the bridge",
  "только": "only", "добавить": "add", "убрать": "remove", "добавь": "add", "убери": "remove",
  "без ударных": "no drums", "без гитары": "no guitar", "без гитар": "no guitars", "без синтезаторов": "no synths",
  "без реверберации": "no reverb", "и": "and", "с": "with", "или": "or", "но": "but", "больше": "more", "меньше": "less",
}

const normalize = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е").replace(/[\s-]+/g, " ")
const dictionary = new Map<string, string>()
let longest = 1
for (const palette of [styles, moods, languages, timbres, singers, phrasing, deliveries, production, instrumentNames,
  excludes, roles, events, dynamics, parts, backing, arrangementTags, expressions]) {
  for (const [label, value] of Object.entries(palette)) {
    const key = normalize(label)
    dictionary.set(key, value)
    longest = Math.max(longest, key.split(" ").length)
  }
}

const needsTranslation = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u

export function englishCue(input: string, palette?: Palette): string | null {
  const clean = input.trim()
  if (palette && Object.hasOwn(palette, clean)) return palette[clean]
  if (!needsTranslation.test(clean)) return clean
  const key = normalize(clean.replace(/[.!?]+$/, ""))
  if (palette) {
    const label = Object.keys(palette).find(item => normalize(item) === key)
    if (label) return palette[label]
  }
  const exact = dictionary.get(key)
  if (exact) return exact

  const result: string[] = []
  const words = clean.replace(/[.!?]+$/, "").split(/\s+/)
  for (let i = 0; i < words.length;) {
    if (!needsTranslation.test(words[i])) {
      result.push(words[i++])
      continue
    }
    let count = Math.min(words.length - i, longest)
    while (count > 0) {
      const match = dictionary.get(normalize(words.slice(i, i + count).join(" ")))
      if (match) {
        result.push(match)
        i += count
        break
      }
      count--
    }
    if (!count) return null
  }
  return result.join(" ")
}
