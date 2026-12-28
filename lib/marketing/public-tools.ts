export const freeTools = [
  { slug: "genre-finder", icon: "audio-effects", label: "Определение жанра", description: "Вероятные стили песни по записи или отдельному фрагменту" },
  { slug: "artist-name-generator", icon: "copyright", label: "Генератор псевдонимов", description: "Идеи имени артиста с переходом к проверке на площадках" },
  { slug: "song-title-generator", icon: "music-generation", label: "Генератор названий песен", description: "Варианты на русском и английском по теме и настроению" },
  { slug: "lrc-editor", icon: "lyrics-sync", label: "Редактор LRC", description: "Синхронизация строк песни с записью и скачивание текста с таймкодами" },
  { slug: "track-analysis", icon: "mastering", label: "Анализ трека", description: "Громкость, спектр, тональность и сравнение с референсом" },
  { slug: "artist-photo", icon: "ai-covers", label: "Фото под все площадки", description: "Карточки артиста, шапки и анонсы из одного фото" },
  { slug: "artist-name-check", icon: "copyright", label: "Проверка имени артиста", description: "Поиск совпадений псевдонима на музыкальных площадках" },
  { slug: "release-check", icon: "music-release", label: "Проверка релиза", description: "Трек, обложка и данные для дистрибуции" },
  { slug: "trim-audio", icon: "snippet", label: "Обрезка песни", description: "Фрагмент по времени или тактам с плавными краями" },
  { slug: "change-key", icon: "audio-effects", label: "Смена тональности", description: "Транспонирование песни или минусовки без изменения темпа" },
  { slug: "bpm", icon: "mastering", label: "Темп трека", description: "Определение BPM по файлу и по ударам" },
  { slug: "delay-reverb", icon: "radio-promotion", label: "Дилей и реверб", description: "Интервалы, частота LFO и длина хвоста по BPM" },
  { slug: "suno-prompts", icon: "music-generation", label: "Промпты для Suno", description: "Звучание, план песни и отдельные поля Style, Lyrics и Exclude" },
  { slug: "word-stress", icon: "lyrics-sync", label: "Ударения в тексте", description: "Автоматическая расстановка и ручная правка для песен и Suno" },
  { slug: "music-visualizer", icon: "videoshots", label: "Визуализатор музыки", description: "Видео из обложки и трека с волной или спектром в такт музыке" },
  { slug: "ai-music-video", icon: "music-videos", label: "Клип по песне", description: "Абстрактный видеоряд с нейросетевым монтажом" },
  { slug: "royalties", icon: "analytics-royalties", label: "Калькулятор роялти", description: "Начисления, комиссия и распределение по долям" },
] as const

export type FreeToolSlug = (typeof freeTools)[number]["slug"]
