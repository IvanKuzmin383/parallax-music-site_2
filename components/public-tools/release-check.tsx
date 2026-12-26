"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { format } from "date-fns"
import { ImagePlus, Music2 } from "lucide-react"
import { clearArtistName, readArtistName } from "@/lib/public-tools/artist-handoff"
import { CopyButton } from "./controls"
import { receiveMaster } from "@/lib/public-tools/stem-transfer"
import { TrackAiLabelingFields } from "@/components/cabinet/upload/track-ai-labeling-fields"
import { TrackMetadataFields, type TrackDraftPatch } from "@/components/cabinet/upload/track-metadata-fields"
import { COVER_AI_LEVEL_LABELS, COVER_AI_LEVELS, type CoverAiLevel } from "@/lib/cover-ai-level"
import {
  getEarliestAvailableReleaseDate, isReleaseDateSelectable, isShortReleaseDate, parseReleaseDateInput,
} from "@/lib/release-date-tiers"
import { validateTrackAiLabeling } from "@/lib/track-ai-labeling"
import { getIncompleteTrackMetadataFields, TRACK_METADATA_FIELD_LABELS } from "@/lib/track-meta-validation"
import type { Track } from "@/lib/tracks"
import type { ReleaseKind } from "@/lib/releases"
import { saveReleaseHandoff, type ReleaseHandoff } from "@/lib/public-tools/release-handoff"
import {
  exportReleaseCover, exportReleaseWav, inspectReleaseAudio, inspectReleaseCover, type CheckedAudio,
} from "@/lib/public-tools/release-media"

function size(file: File) {
  return (file.size / 1024 ** 2).toFixed(2) + " МиБ"
}

function useFileUrl(file?: File) {
  const [url, setUrl] = useState("")
  useEffect(() => {
    const next = file ? URL.createObjectURL(file) : ""
    setUrl(next)
    return () => { if (next) URL.revokeObjectURL(next) }
  }, [file])
  return url
}

function useMediaCheck<T extends { file: File; issue: string | null }>(inspect: (file: File) => Promise<T>) {
  const [input, setInput] = useState<T>()
  const [copy, setCopy] = useState<File>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const ready = copy ?? (input && !input.issue ? input.file : undefined)
  const url = useFileUrl(copy ?? input?.file)

  function resetCopy() {
    setError("")
    setCopy(undefined)
  }

  async function pick(file?: File) {
    if (busy) return
    resetCopy()
    setInput(undefined)
    if (!file) return
    setBusy(true)
    try {
      setInput(await inspect(file))
    } catch (e) {
      setError(e instanceof Error && !(e instanceof DOMException) ? e.message : "Не удалось прочитать файл. Выберите его заново.")
    } finally {
      setBusy(false)
    }
  }

  async function convert(make: (value: T) => Promise<File>) {
    if (!input || busy) return
    resetCopy()
    setBusy(true)
    try {
      setCopy(await make(input))
    } catch (e) {
      setError(e instanceof Error && !(e instanceof DOMException) ? e.message : "Браузер не смог обработать файл.")
    } finally {
      setBusy(false)
    }
  }
  return { input, copy, ready, url, busy, error, pick, convert, resetCopy }
}

function Picker({ audio, busy, value, onPick }: {
  audio?: boolean; busy: boolean; value?: File; onPick: (file?: File) => void
}) {
  const name = audio ? "трек" : "обложку"
  const Icon = audio ? Music2 : ImagePlus
  return <>
    <label className="pm-drop focus-within:ring-2"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!busy && e.dataTransfer.files[0]) onPick(e.dataTransfer.files[0])
      }}>
      <Icon aria-hidden="true" size={26} />
      <strong>{value ? "Заменить " : "Выбрать "}{name}</strong>
      <span className="pm-note break-all">{value ? value.name + " · " + size(value) :
        audio ? "До 120 МиБ. WAV или MP3, M4A, FLAC до 12 минут" : "JPEG, PNG или WebP до 40 МиБ"}</span>
      <input type="file" className="sr-only" aria-label={"Выбрать " + name}
        accept={audio ? ".wav,.mp3,.m4a,.flac,audio/*" : ".jpg,.jpeg,.png,.webp"} disabled={busy}
        onChange={(e) => {
          if (e.target.files?.[0]) onPick(e.target.files[0])
          e.target.value = ""
        }} />
    </label>
    {busy && <p className="pm-note" role="status">Обрабатываем в браузере…</p>}
  </>
}

function Result({ media, label }: {
  media: {
    ready?: File; error: string; busy: boolean; copy?: File; url: string
    input?: { issue: string | null }; pick: (file?: File) => void
  }
  label: string
}) {
  return <>
    <div role="status" className="space-y-2">
      {media.error && <p className="pm-error">{media.error}</p>}
      {media.ready
        ? <p className="pm-ok">{media.copy ? "Копия соответствует" : "Исходник соответствует"} требованиям · {size(media.ready)}</p>
        : !media.busy && !media.error && <p className={media.input ? "pm-error" : "pm-note"}>
          {media.input ? "Нужно исправить. " + media.input.issue : "Не проверено"}
        </p>}
    </div>
    {media.input && <div className="pm-actions">
      {media.ready && media.url && <a className="pm-btn pm-primary" href={media.url} download={media.ready.name}>
        Скачать {label}
      </a>}
      <button type="button" className="pm-btn" disabled={media.busy} onClick={() => media.pick()}>Убрать файл</button>
    </div>}
  </>
}

function SoundReport({ input }: { input: CheckedAudio }) {
  const { format, buffer, levels } = input
  return <div className="pm-note space-y-2">
    <p>{format
      ? [format.audioFormat === 1 ? "WAV PCM" : "WAV", format.sampleRate + " Гц", format.bitsPerSample + " бит"].join(" · ")
      : "Аудио"} · Каналов {buffer.numberOfChannels} · {buffer.duration.toFixed(1)} с</p>
    <p>Оценка исходника · {levels.lufs === null ? "LUFS недоступны" : levels.lufs.toFixed(1) + " LUFS"}
      {levels.peakDb !== null && " · Пик " + levels.peakDb.toFixed(1) + " dBFS"}</p>
    <p>{levels.silent ? "Запись почти неслышна. Проверьте громкость." :
      "Тишина в начале " + levels.intro.toFixed(2) + " с, в конце " + levels.outro.toFixed(2) + " с."}</p>
    {levels.peakDb !== null && levels.peakDb >= -0.1 && <p>Рекомендация. Проверьте пики на слух перед выпуском.</p>}
    {!format && <p>Перекодирование MP3 или M4A в WAV не восстановит потерянные при сжатии детали.</p>}
  </div>
}

// Те же поля, что в кабинете. Служебные поля этого локального представления в перенос не входят.
const emptyTrack: Track = {
  id: "local", userId: "", status: "draft", createdAt: "", updatedAt: "",
  artistName: "", labelName: "", streamingScope: "all", fixPackCreditsCharged: false,
  coverPath: "", needsAiCover: false, audioPath: "", trackName: "", trackVersion: "",
  genre: "" as Track["genre"], mood: "", shortDescription: "", lyricsText: "", lyricsLanguage: "",
  lyricsMatchConfirmed: false, musicAuthor: "", lyricsAuthor: "", musicRights: "", musicAiService: "",
  lyricsRights: "", performanceRights: "", isInstrumental: false, hasExplicitLanguage: null,
  backingAuthor: "", transferFromOtherDistributor: false,
}

function downloadMetadata(value: ReleaseHandoff) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }))
  const link = document.createElement("a")
  link.href = url
  link.download = "release-metadata.json"
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export default function ReleaseCheck() {
  const audio = useMediaCheck(inspectReleaseAudio)
  const [mix, setMix] = useState<File | null>()
  useEffect(() => receiveMaster(setMix), [])
  const cover = useMediaCheck(inspectReleaseCover)
  const [bits, setBits] = useState<16 | 24>(16)
  const [duplicate, setDuplicate] = useState(false)
  const [crop, setCrop] = useState(true)
  const [type, setType] = useState<"jpeg" | "png">("jpeg")
  const [kind, setKind] = useState<ReleaseKind>("single")
  const [title, setTitle] = useState("")
  const [artistName, setArtistName] = useState("")
  const [releaseDate, setReleaseDate] = useState("")
  const [coverAi, setCoverAi] = useState<CoverAiLevel | "">("")
  const [fields, setFields] = useState<TrackDraftPatch>({})
  const [open, setOpen] = useState(false)
  const [consent, setConsent] = useState(false)
  const [incoming, setIncoming] = useState<ReturnType<typeof readArtistName>>(null)
  useEffect(() => {
    const saved = readArtistName()
    if (!saved) return
    setIncoming(saved)
    setOpen(true)
    const timer = window.setTimeout(() => {
      if (!readArtistName()) setIncoming(null)
    }, saved.expires - Date.now() + 10)
    return () => window.clearTimeout(timer)
  }, [])

  function finishNameTransfer(insert: boolean) {
    const saved = readArtistName()
    if (insert && saved && saved.name === incoming?.name && !artistName.trim()) setArtistName(saved.name)
    clearArtistName()
    setIncoming(null)
  }
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    const expand = () => { if (location.hash === "#metadata") setOpen(true) }
    expand()
    window.addEventListener("hashchange", expand)
    return () => window.removeEventListener("hashchange", expand)
  }, [])

  const mono = audio.input?.buffer.numberOfChannels === 1
  const date = parseReleaseDateInput(releaseDate)
  const validDate = date && isReleaseDateSelectable(date)
  const track = { ...emptyTrack, trackName: kind === "single" ? title : "", ...fields }
  const touched = Boolean(title || artistName || releaseDate || coverAi || kind === "album" || Object.keys(fields).length)
  const issues = [
    !title.trim() && "Название релиза",
    !artistName.trim() && "Имя артиста",
    !validDate && "Дата релиза",
    !coverAi && "Участие ИИ в обложке",
    ...getIncompleteTrackMetadataFields(track, {
      requireAudio: false, requireLyricsMatchConfirmed: true, lyricsMatchConfirmed: track.lyricsMatchConfirmed,
    }).map((key) => TRACK_METADATA_FIELD_LABELS[key]),
    validateTrackAiLabeling(track.aiLabeling),
  ].filter(Boolean)
  const trackFields = { ...fields }
  if (track.trackName.trim()) trackFields.trackName = track.trackName.trim()
  else delete trackFields.trackName
  const metadata: ReleaseHandoff = touched ? {
    title: title.trim(), artistName: artistName.trim(), releaseDate, kind, coverCreatedWithAi: coverAi || undefined,
    track: Object.keys(trackFields).length ? trackFields : undefined,
  } : {}

  async function transfer() {
    if (!consent || saving) return
    setSaving(true)
    setError("")
    try {
      await saveReleaseHandoff({
        ...metadata,
        releaseDate: validDate ? releaseDate : undefined,
        audio: audio.ready,
        cover: cover.ready,
      })
      window.location.assign("/cabinet/upload")
    } catch {
      setError("Не удалось сохранить копию в браузере. Скачайте файлы и выберите их в кабинете вручную.")
      setSaving(false)
    }
  }

  return <div className="pm-stack">
    <div className="pm-grid">
      <section id="wav" className="pm-stack pm-box scroll-mt-24">
        <h2>Проверить трек</h2>
        {mix && !audio.input && !audio.busy && <div className="pm-actions">
          <button type="button" className="pm-btn pm-primary" onClick={() => {
            setMix(undefined)
            void audio.pick(mix)
          }}>Проверить микс из редактора</button>
          <button type="button" className="pm-btn" onClick={() => setMix(undefined)}>Пропустить</button>
        </div>}
        {mix === null && <p className="pm-note">Связь с микшером прервалась. Мастер можно выбрать с устройства.</p>}
        <p className="pm-note">Для выпуска нужен WAV PCM, 44 100 Гц, 16 или 24 бита, от двух каналов, до 80 МиБ.</p>
        <Picker audio busy={audio.busy} value={audio.input?.file} onPick={(file) => {
          setMix(undefined)
          setDuplicate(false)
          void audio.pick(file)
        }} />
        {audio.input && <>
          <SoundReport input={audio.input} />
          {audio.url && <audio controls aria-label={audio.copy ? "Готовый WAV" : "Исходный трек"} src={audio.url} />}
          <label className="pm-field">Формат копии
            <select value={bits} disabled={audio.busy} onChange={(e) => {
              setBits(e.target.value === "24" ? 24 : 16)
              audio.resetCopy()
            }}>
              {[16, 24].map((n) => <option key={n} value={n}>WAV · 44 100 Гц · {n} бит · стерео</option>)}
            </select>
          </label>
          {mono && <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={duplicate} disabled={audio.busy}
              onChange={(e) => { setDuplicate(e.target.checked); audio.resetCopy() }} />
            Скопировать моно в оба канала. Пространственного стереоэффекта это не добавит.
          </label>}
          {audio.input.buffer.numberOfChannels > 2 && <p className="pm-note">В копии каналы будут сведены в стерео.</p>}
          <button type="button" className="pm-btn" disabled={audio.busy || (mono && !duplicate)}
            onClick={() => void audio.convert((input) => exportReleaseWav(input, bits))}>
            Подготовить WAV
          </button>
        </>}
        <Result media={audio} label="WAV" />
      </section>

      <section id="cover" className="pm-stack pm-box scroll-mt-24">
        <h2>Проверить обложку</h2>
        <p className="pm-note">Для выпуска нужен квадрат 3000 × 3000 пикселей в JPEG или PNG до 20 МиБ.</p>
        <Picker busy={cover.busy} value={cover.input?.file} onPick={cover.pick} />
        {cover.input ? <>
          <p className="pm-note">Исходник · {cover.input.width} × {cover.input.height} пикселей</p>
          {cover.url && <div className="aspect-square w-48 max-w-full self-center overflow-hidden rounded-xl bg-black"
            role="img" aria-label="Предпросмотр квадратной обложки"
            style={{ backgroundImage: "url(" + cover.url + ")", backgroundSize: crop ? "cover" : "contain", backgroundPosition: "center", backgroundRepeat: "no-repeat" }} />}
          {Math.min(cover.input.width, cover.input.height) < 3000 &&
            <p className="pm-note">Рекомендация. Возьмите исходник крупнее, при увеличении может потеряться резкость.</p>}
          <label className="pm-field">Кадрирование
            <select disabled={cover.busy} value={crop ? "crop" : "pad"} onChange={(e) => {
              setCrop(e.target.value === "crop")
              cover.resetCopy()
            }}>
              <option value="crop">Обрезать по центру</option>
              <option value="pad">Вписать с чёрными полями</option>
            </select>
          </label>
          <label className="pm-field">Формат копии
            <select disabled={cover.busy} value={type} onChange={(e) => {
              setType(e.target.value === "png" ? "png" : "jpeg")
              cover.resetCopy()
            }}>
              <option value="jpeg">JPEG</option>
              <option value="png">PNG</option>
            </select>
          </label>
          <button className="pm-btn" type="button" disabled={cover.busy}
            onClick={() => void cover.convert((input) => exportReleaseCover(input, crop, type))}>
            Подготовить 3000 × 3000
          </button>
        </> : <Link className="pm-note underline" href="/features/ai-covers">Создать обложку с ИИ</Link>}
        <Result media={cover} label="обложку" />
      </section>
    </div>

    <details id="metadata" className="pm-box scroll-mt-24" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-lg font-semibold">Проверить данные релиза</summary>
      {open && <div className="pm-stack mt-5">
        {incoming && <div className="pm-stack pm-box">
          <p>Имя из проверки на площадках <strong>«{incoming.name}»</strong></p>
          <div className="pm-actions">
            {artistName.trim()
              ? <CopyButton value={incoming.name}>Скопировать проверенное имя</CopyButton>
              : <button type="button" className="pm-btn pm-primary" onClick={() => finishNameTransfer(true)}>Подставить имя</button>}
            <button type="button" className="pm-btn" onClick={() => finishNameTransfer(false)}>Отменить перенос</button>
          </div>
        </div>}
        <div className="pm-grid">
          <label className="pm-field">Название релиза
            <input maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="pm-field">Имя артиста или группы
            <input maxLength={100} value={artistName} onChange={(e) => setArtistName(e.target.value)} />
          </label>
          <label className="pm-field">Тип релиза
            <select value={kind} onChange={(e) => setKind(e.target.value as ReleaseKind)}>
              <option value="single">Сингл</option><option value="album">Альбом</option>
            </select>
          </label>
          <label className="pm-field">Дата релиза
            <input type="date" value={releaseDate} onChange={(e) => setReleaseDate(e.target.value)} />
          </label>
        </div>
        <Link href="/tools/artist-name-check" target="_blank" rel="noopener noreferrer" className="pm-note underline self-start">
          Проверить имя артиста в новой вкладке
        </Link>
        {kind === "album" && <p className="pm-note">Проверяем один трек. Для альбома добавьте остальные треки в кабинете.</p>}
        <p role="status" className={releaseDate && !validDate ? "pm-error" : "pm-note"}>
          {date && validDate
            ? isShortReleaseDate(date)
              ? "Короткий срок. В кабинете потребуется подтверждение. Для питчинга оставьте хотя бы 14 дней."
              : "Дата подходит по базовому календарю."
            : "Выберите будний день начиная с " + format(getEarliestAvailableReleaseDate(), "dd.MM.yyyy") + "."}
          {" "}Доступность даты и условия выпуска уточняются в кабинете.
        </p>
        <label className="pm-field">При создании обложки использовался ИИ?
          <select value={coverAi} onChange={(e) => setCoverAi(e.target.value as CoverAiLevel | "")}>
            <option value="">Выберите вариант</option>
            {COVER_AI_LEVELS.map((n) => <option key={n} value={n}>{COVER_AI_LEVEL_LABELS[n]}</option>)}
          </select>
        </label>
        <h3>Данные трека</h3>
        <TrackMetadataFields track={track} showTransferFields onChange={(patch) => setFields((v) => ({ ...v, ...patch }))} />
        <h3>Участие ИИ в треке</h3>
        <TrackAiLabelingFields trackId={track.id} value={track.aiLabeling}
          onChange={(aiLabeling) => setFields((v) => ({ ...v, aiLabeling }))} />
        {touched && <button className="pm-btn self-start" type="button" onClick={() => downloadMetadata(metadata)}>
          Скачать данные в JSON
        </button>}
      </div>}
    </details>
    <p role="status" className={!touched ? "pm-note" : issues.length ? "pm-error" : "pm-ok"}>
      {!touched ? "Данные релиза не проверены" : issues.length
        ? "Проверьте поля. " + issues.join(" · ") : "Обязательные данные заполнены."}
    </p>

    <section className="pm-box pm-stack">
      <h2>Продолжить выпуск</h2>
      <p className="pm-note">Можно перенести часть релиза. Файлы с ошибками останутся здесь.
        Проверка не подтверждает права на музыку и не гарантирует прохождение модерации.</p>
      {(audio.ready || cover.ready || touched) ? <>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={consent} disabled={saving} onChange={(e) => setConsent(e.target.checked)} />
          <span>Разрешаю сохранить в этом браузере для нового черновика
            {" "}{[audio.ready && "WAV", cover.ready && "обложку", touched && "данные релиза"].filter(Boolean).join(", ")}.
            Для переноса откройте черновик в этой вкладке в течение 30 минут. Загрузку файлов нужно подтвердить после входа.</span>
        </label>
        <button type="button" disabled={!consent || saving || audio.busy || cover.busy} className="pm-btn pm-primary self-start"
          onClick={() => void transfer()}>{saving ? "Сохраняем…" : "Продолжить выпуск в Parallax"}</button>
        {error && <p role="alert" className="pm-error">{error}</p>}
      </> : null}
      <Link href="/cabinet/upload" className="pm-note underline self-start">Открыть кабинет без переноса</Link>
    </section>
  </div>
}
