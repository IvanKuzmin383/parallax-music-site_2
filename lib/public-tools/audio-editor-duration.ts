// Check compressed files before allocating memory for decoded samples.
export async function checkDuration(file: File, maxMinutes: number) {
  const url = URL.createObjectURL(file)
  try {
    const duration = await audioDuration(url)
    if (!Number.isFinite(duration) || duration > maxMinutes * 60 + 1) {
      throw new RangeError("Выберите запись до " + maxMinutes + " минут с известной длительностью.")
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function audioDuration(url: string): Promise<number> {
  const player = new Audio()
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      player.preload = "metadata"
      timeout = setTimeout(() => reject(new Error("Не удалось получить длительность аудио")), 15000)
      player.onloadedmetadata = () => resolve()
      player.onerror = () => reject(new Error("Не удалось прочитать аудиофайл"))
      player.src = url
    })
    return player.duration
  } finally {
    clearTimeout(timeout)
    player.onerror = player.onloadedmetadata = null
    player.removeAttribute("src")
    player.load()
  }
}
