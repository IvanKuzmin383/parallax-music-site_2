// Editor labels are independent of the English musical directions.
export type Palette = Record<string, string>
export function phrase(palette: Palette, key: string) {
  return Object.hasOwn(palette, key) ? palette[key] : key.trim()
}

export const styles: Palette = {
  "Инди-поп": "indie pop", "Дрим-поп": "dream pop", "Синтвейв": "synthwave", "Синти-поп": "synth pop",
  "Арт-поп": "art pop", "Диско": "disco", "Диско-фанк": "disco funk", "Хип-хоп": "hip hop",
  "Дрилл": "drill", "Трэп": "trap", "Фонк": "phonk", "Лоу-фай": "lo-fi beats", "Соул": "soul",
  "Неосоул": "neo soul", "R&B": "contemporary R&B", "Джаз": "jazz", "Блюз": "blues",
  "Босанова": "bossa nova", "Афробитс": "Afrobeats", "Регги": "reggae", "Реггетон": "reggaeton",
  "Инди-рок": "indie rock", "Поп-панк": "pop punk", "Гранж": "grunge", "Шугейз": "shoegaze",
  "Построк": "post-rock", "Прогрессив-метал": "progressive metal", "Хард-рок": "hard rock",
  "Фолк": "acoustic folk", "Кантри": "country", "Киномузыка": "cinematic score", "Неоклассика": "neoclassical",
  "Эмбиент": "ambient", "Трип-хоп": "trip hop", "Дип-хаус": "deep house", "Гараж": "UK garage",
  "Техно": "techno", "Драм-н-бейс": "drum and bass", "Брейкбит": "breakbeat", "Транс": "trance",
  "Дабстеп": "dubstep", "Хардстайл": "hardstyle", "Шансон": "Russian chanson", "Эстрада": "orchestral pop",
}

export const moods: Palette = {
  "Светлая грусть": "bittersweet", "Спокойное": "tranquil", "Энергичное": "driving", "Мечтательное": "dreamlike",
  "Тревожное": "uneasy", "Приподнятое": "uplifting", "Тёмное": "brooding", "Лёгкое": "carefree",
  "Ностальгия": "nostalgic", "Камерное": "intimate", "Дерзкое": "defiant", "Игривое": "playful",
  "Нежное": "tender", "Торжественное": "majestic", "Отстранённое": "detached", "Ярость": "furious",
}

export const singers: Palette = {
  "Женский": "female lead", "Мужской": "male lead", "Дуэт": "vocal duet", "Хор": "choir",
  "Речитатив": "rhythmic rap delivery", "Шёпот": "whispered vocals", "Без вокала": "instrumental",
}
export const languages: Palette = {
  "Русский": "Russian", "Английский": "English", "Казахский": "Kazakh", "Испанский": "Spanish",
  "Немецкий": "German", "Французский": "French", "Итальянский": "Italian", "Японский": "Japanese",
  "Португальский": "Portuguese", "Китайский": "Mandarin", "Корейский": "Korean", "Турецкий": "Turkish",
  "Украинский": "Ukrainian", "Татарский": "Tatar", "Арабский": "Arabic", "Белорусский": "Belarusian",
}
export const timbres: Palette = {
  "Бархат": "velvety", "Звонкий": "bright, ringing", "С хрипотцой": "raspy", "Придыхание": "breathy",
  "Низкий": "low-register", "Тонкий": "delicate", "Грудной": "resonant chest voice", "Носовой": "nasal",
  "Бас": "bass register", "Баритон": "baritone", "Тенор": "tenor", "Контральто": "contralto",
  "Меццо": "mezzo-soprano", "Сопрано": "soprano",
}
export const deliveries: Palette = {
  "Речь": "spoken word", "Распев": "legato", "Фальцет": "falsetto", "Вполголоса": "half voice",
  "С напором": "belted", "Ровный флоу": "even rap flow", "Двойной темп": "double-time flow",
  "Отрывисто": "staccato", "Речитатив": "rap", "Мелизмы": "melismatic", "Скрим": "screamed",
  "Гроул": "growled", "Шёпот": "whispered", "Гармонии": "layered harmony",
}
export const phrasing: Palette = {
  "Тянуть окончания": "sustain the ends of phrases", "Чёткие согласные": "accent the consonants",
  "Оставлять паузы": "leave space between lines", "Петь с опозданием": "sing behind the beat",
  "Заходить из-за такта": "start lines before the downbeat", "Отвечать бэк-вокалом": "answer each line with backing vocals",
  "Наращивать напор": "build intensity with every line", "Нырять в нижний регистр": "drop down an octave at the turnaround",
}

export const instruments: Record<string, Palette> = {
  "Клавиши": {
    "Рояль": "grand piano", "Пианино с фетром": "felt piano", "Электропиано": "electric piano",
    "Орган": "tonewheel organ", "Клавинет": "clavinet", "Аккордеон": "accordion",
  },
  "Струны": {
    "Акустическая гитара": "acoustic guitar", "Нейлоновая гитара": "nylon guitar", "Электрогитара": "electric guitar",
    "Перегруженная гитара": "distorted guitar", "Банджо": "banjo", "Домбра": "dombra", "Мандолина": "mandolin",
    "Скрипка": "violin", "Виолончель": "cello", "Струнный квартет": "string quartet", "Арфа": "harp",
  },
  "Ритм": {
    "Живые барабаны": "acoustic drum kit", "Щётки": "brushed drums", "Драм-машина": "drum machine",
    "Брейк": "chopped drum break", "Сухой снейр": "dry snare", "Бочка": "kick drum", "Хэты": "hi-hats",
    "Шейкер": "shaker", "Бубен": "tambourine", "Конги": "congas", "Том-томы": "tom-toms", "Хлопки": "handclaps",
    "Вибрафон": "vibraphone", "Маримба": "marimba",
  },
  "Бас": {
    "Мягкий бас": "round bass", "Бас-гитара": "electric bass", "Контрабас": "upright bass",
    "Пульсирующий бас": "pulsing synth bass", "Саб": "sub bass", "808": "sliding 808 bass", "Риз": "reese bass",
  },
  "Синтез": {
    "Аналоговые синтезаторы": "analog synths", "Арпеджиатор": "synth arpeggio", "Пэд": "synth pad",
    "Лид": "synth lead", "Сэмплер": "sampler", "Терменвокс": "theremin", "Щипковый синт": "synth plucks",
  },
  "Духовые": {
    "Саксофон": "saxophone", "Сурдина на трубе": "muted trumpet", "Труба": "trumpet", "Тромбон": "trombone",
    "Флейта": "flute", "Кларнет": "clarinet", "Валторна": "French horn", "Губная гармоника": "harmonica",
  },
}
export const instrumentNames: Palette = Object.assign({}, ...Object.values(instruments))
export const roles: Palette = {
  "Мелодия": "carrying the melody", "Пульс": "driving the rhythm", "Опора": "anchoring the low end",
  "Аккорды": "playing the chords", "Фон": "in the distance", "Ответы": "playing short responses",
  "Соло": "taking the solo", "Рифф": "repeating a riff", "Вступление": "opening the track",
}
export const production: Palette = {
  "Близкий микс": "close-miked", "Тёплая лента": "tape saturation", "Короткая комната": "short room ambience",
  "Большой зал": "long hall reverb", "Широкое стерео": "wide stereo image", "Моно": "mono mix",
  "Сухой микс": "dry mix", "Боковая компрессия": "pumping sidechain", "Живая динамика": "natural dynamics",
  "Кассетный шум": "cassette hiss", "Ломаный ритм": "syncopated groove", "Свинг": "swung rhythm",
  "Эхо на долях": "tempo-synced echoes", "Зернистость": "granular textures", "Детюнинг": "subtle pitch drift",
  "Обратные хвосты": "reversed swells", "Свободный темп": "rubato", "Чистая запись": "pristine recording",
}
export const excludes: Palette = {
  "Речь": "spoken word", "Импровизации": "vocal ad-libs", "Гул голосом": "humming", "Бэк-вокал": "backing vocals",
  "Крики": "screaming", "Рэп": "rap", "Автотюн": "hard pitch correction", "Хор": "choir",
  "Перегруз": "distortion", "Реверберация": "reverb", "Эхо": "echoes", "Синтезаторы": "synths",
  "Свинг": "swing", "Барабаны": "drums", "Гитары": "guitars", "Шум плёнки": "tape hiss",
  "Длинное вступление": "long intro", "Резкий обрыв": "abrupt ending", "Смена темпа": "tempo changes",
}
export const parts: Palette = {
  "Вступление": "Intro", "Куплет": "Verse", "Предприпев": "Pre-Chorus", "Припев": "Chorus",
  "Постприпев": "Post-Chorus", "Хук": "Hook", "Бридж": "Bridge", "Соло": "Solo", "Пауза": "Break",
  "Интерлюдия": "Interlude", "Разгон": "Build", "Дроп": "Drop", "Кода": "Outro", "Финал": "Final Chorus",
  "Брейкдаун": "Breakdown", "Бит": "Beat Switch", "Финальный аккорд": "End",
  "Инструментальное вступление": "Instrumental Intro", "Инструментальный финал": "Instrumental Outro",
  "Речитатив": "Rap Verse", "Проигрыш": "Instrumental", "Затухание": "Fade Out",
}
export const dynamics: Palette = {
  "Едва слышно": "hushed", "Спокойно": "restrained", "С нарастанием": "crescendo", "Плотно": "full arrangement",
  "На пике": "peak intensity", "На спад": "decrescendo", "С остановкой": "hard stop",
}
export const endings: Palette = {
  "Последний аккорд": "sustain the last chord", "Стоп всей группы": "full band stop",
  "Хвост реверберации": "let the reverb tail decay",
  "Постепенное затухание": "slow fade to silence", "Повтор мотива": "reprise the opening motif",
}
export const events: Palette = {
  "Шум города": "street ambience", "Пластинка": "vinyl crackle", "Волны": "ocean waves",
  "Дождь": "rainfall", "Гром": "thunder", "Шаги": "footsteps", "Аплодисменты": "applause",
  "Обратная тарелка": "reverse cymbal", "Телефон": "phone ringing", "Пульс": "heartbeat", "Тишина": "silence",
}
export const arrangementTags: Palette = {
  "Без барабанов": "drums drop out", "Только бас": "bass alone", "Бас": "bass enters",
  "Барабаны": "drums enter", "Бочка в четверть": "four-on-the-floor kick", "Сбивка": "drum fill",
  "Рифф": "guitar riff", "Соло": "instrumental solo", "Струнные": "strings swell",
  "Пианино": "piano chords", "Арпеджио": "rolling arpeggio", "Приглушённая гитара": "palm-muted guitar",
  "Синтезатор": "synth lead", "Нарастание": "gradual build", "Без баса": "bass drops out",
  "Половинный темп": "half-time feel", "Смена ритма": "beat switch", "Пауза перед входом": "brief rest before the downbeat",
  "Резкий переход": "hard cut", "Плавный переход": "seamless transition", "Фильтр открывается": "opening low-pass filter",
  "Полный состав": "full band", "Разреженно": "sparse arrangement", "Затухание": "fade out",
}
export const backing: Palette = {
  "Без бэков": "no backing vocals", "Даблы": "double-tracked lead", "Гармонии": "layered vocal harmonies",
  "Ответ хора": "choir answers the lead", "В унисон": "unison vocals", "Октава выше": "upper octave double",
  "Октава ниже": "lower octave double", "Эхо последних слов": "backing voices echo the last words",
  "Вопрос и ответ": "call and response vocals", "Подпевки": "soft backing vocals", "Импровизации": "vocal ad-libs",
}
