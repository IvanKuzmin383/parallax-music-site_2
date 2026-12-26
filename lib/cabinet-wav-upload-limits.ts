// При загрузке релиза Busboy прерывает поток уже на границе лимита.
export const MAX_RELEASE_WAV_MIB = 80
export const RELEASE_WAV_LIMIT_BYTES = MAX_RELEASE_WAV_MIB * 1024 * 1024

/** Исходники для обработки, мастеринга и старых форм загрузки. */
export const MAX_CABINET_WAV_MB = 120

export const MAX_CABINET_WAV_BYTES = MAX_CABINET_WAV_MB * 1024 * 1024

export function cabinetWavMaxSizeError(subject = "Размер аудиофайла"): string {
  return `${subject} не должен превышать ${MAX_CABINET_WAV_MB} MB`
}
