"use client"

import Image from "next/image"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { clearNamingChoice, readNamingChoice } from "@/lib/public-tools/naming-handoff"
import { ArrowRight, ArrowUpRight, Search } from "lucide-react"
import { PLATFORM_ICON_SRC } from "@/lib/smartlink-platforms"
import { keepArtistName } from "@/lib/public-tools/artist-handoff"
import { nameVariants, type Catalog, type MatchKind } from "@/lib/public-tools/artist-names"
import { catalogs, searchLink, type ArtistMatch, type SearchReport } from "@/lib/public-tools/artist-search"
import { CopyButton } from "./controls"
import styles from "./artist-name-check.module.css"

const labels: Record<Catalog, string> = { apple: "Apple Music", yandex: "Яндекс Музыка", spotify: "Spotify" }
const matchTypes: Record<MatchKind, string> = { exact: "Точное совпадение", variant: "Вариант написания", similar: "Похожее имя" }
type State = SearchReport | "loading" | "limited" | "unavailable"
type Check = { terms: string[]; sources: Partial<Record<Catalog, State>> }
const external = { target: "_blank", rel: "noopener noreferrer", referrerPolicy: "no-referrer" } as const

function Profiles({ matches }: { matches: ArtistMatch[] }) {
  return <details className={styles.profiles}>
    <summary>Профили ({matches.length})</summary>
    <ul>
      {matches.map(({ id, name, url, kind }) =>
        <li key={id}>
          <a {...external} href={url}>
            <span>{name}<small>{matchTypes[kind]} · ID {id}</small></span><ArrowUpRight size={17} aria-hidden />
          </a>
        </li>)}
    </ul>
  </details>
}

function Result({ id, state, total, retry }: {
  id: Catalog
  state: State
  total: number
  retry: () => void
}) {
  const platform = labels[id]
  if (state === "loading") return <p role="status" className="pm-note">Ищем в {platform}…</p>
  if (state === "limited" || state === "unavailable") return <div className="pm-actions">
    <p role="status" className="pm-error">{state === "limited"
      ? "Лимит запросов в " + platform + ". Повторите через минуту."
      : "Поиск в " + platform + " временно недоступен."}</p>
    <button type="button" className="pm-btn" onClick={retry}>Повторить поиск</button>
  </div>

  const partial = state.checked < total
  const exact = state.matches.some((match) => match.kind === "exact")
  const verdict = exact ? "есть совпадения" : state.matches.length ? "есть похожие имена"
    : partial ? "проверена часть вариантов" : "совпадений не найдено"
  return <div className={styles.summary}>
    <div role="status">
      <h2>В {platform} {verdict}</h2>
      {partial && <p className="pm-note">Проверено вариантов {state.checked} из {total}.</p>}
      {state.truncated && !state.matches.length && <p className="pm-note">Поиск охватывает первую страницу выдачи.</p>}
    </div>
    {partial && <button type="button" className="pm-btn" onClick={retry}>Повторить поиск</button>}
  </div>
}

function CatalogPanel({ id, terms, state }: { id: Catalog; terms: string[]; state?: State }) {
  return <section className="pm-box" aria-label={labels[id]}>
    <div className={styles.brand}>
      <Image src={PLATFORM_ICON_SRC[id === "apple" ? "appleMusic" : id]} width={34} height={34} alt="" unoptimized />
      <h2>{labels[id]}</h2>
    </div>
    {terms.map((term) => <a className={styles.term} key={term} {...external} href={searchLink(id, term)}
      aria-label={"Искать «" + term + "» в " + labels[id] + " в новой вкладке"}>
      <span>Искать «{term}»</span><ArrowUpRight size={17} aria-hidden />
    </a>)}
    {typeof state === "object" && state.matches.length > 0 && <Profiles matches={state.matches} />}
  </section>
}

export default function ArtistNameCheck({ automatic }: { automatic: Catalog[] }) {
  const router = useRouter()
  const [name, setName] = useState("")
  const [alternative, setAlternative] = useState("")
  const [check, setCheck] = useState<Check | null>(null)
  const [error, setError] = useState("")
  const [transferError, setTransferError] = useState(false)
  const request = useRef<AbortController | null>(null)

  useEffect(() => {
    if (location.hash !== "#from-generator") return
    const choice = readNamingChoice("artist")
    if (choice) {
      setName(current => current || choice)
      clearNamingChoice("artist")
    }
  }, [])
  useEffect(() => () => request.current?.abort(), [])
  const terms = nameVariants(name, alternative.trim())
  const pending = check && Object.values(check.sources).includes("loading")

  function reset() {
    request.current?.abort()
    setCheck(null)
    setError("")
    setTransferError(false)
  }

  async function lookup(id: Catalog, controller: AbortController) {
    const update = (value: State) => {
      if (controller.signal.aborted) return
      setCheck((prev) => prev && { ...prev, sources: { ...prev.sources, [id]: value } })
    }
    update("loading")
    try {
      const response = await fetch("/api/tools/artist-name-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ catalog: id, name, alternative: alternative.trim() }),
        signal: controller.signal,
        cache: "no-store",
        credentials: "omit",
      })
      if (response.status === 429) update("limited")
      else if (!response.ok) update("unavailable")
      else {
        const data = await response.json() as SearchReport
        update(Array.isArray(data?.matches) && data.checked > 0 ? data : "unavailable")
      }
    } catch { update("unavailable") }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!terms.length) {
      setError("Введите имя от 1 до 90 символов. Проверьте оба поля и удалите невидимые символы.")
      return
    }
    reset()
    const controller = new AbortController()
    request.current = controller
    setCheck({ terms, sources: {} })
    for (const id of automatic) void lookup(id, controller)
  }

  return <div className="pm-stack">
    <form id="from-generator" className="pm-stack scroll-mt-24" onSubmit={submit}>
      <p className="pm-note">
        Автоматически проверим имя в {automatic.map(id => labels[id]).join(", ")}.
        {automatic.length < catalogs.length && <> Для поиска вручную дадим ссылки на {catalogs.filter(id => !automatic.includes(id)).map(id => labels[id]).join(" и ")}.</>}
      </p>
      <div className={styles.fields}>
        <label className="pm-field">Имя артиста или группы
          <input required maxLength={90} autoComplete="off" placeholder="Например, Кино" value={name}
            onChange={(e) => { reset(); setName(e.target.value) }} />
        </label>
        <label className="pm-field">Другое написание (по желанию)
          <input maxLength={90} autoComplete="off" placeholder="Например, Kino" value={alternative}
            onChange={(e) => { reset(); setAlternative(e.target.value) }} />
        </label>
        <button className="pm-btn pm-primary" disabled={!!pending} type="submit">
          <Search size={17} aria-hidden />{pending ? "Ищем…" : "Проверить имя"}
        </button>
      </div>
      {error && <p role="alert" className="pm-error">{error}</p>}
    </form>
    {check && <>
      {automatic.map((id) => <Result key={id} id={id} state={check.sources[id] ?? "loading"} total={check.terms.length}
        retry={() => { if (request.current) void lookup(id, request.current) }}
      />)}
      <div className={styles.catalogs}>
        {catalogs.map((id) => <CatalogPanel key={id} id={id} terms={check.terms} state={check.sources[id]} />)}
      </div>
    </>}
    {check && <section className={styles.release}>
      <div>
        <h2>Подготовить релиз под именем «{check.terms[0]}»</h2>
        <p className="pm-note">Имя сохранится для переноса в этой вкладке на 30 минут. Подстановку нужно подтвердить.</p>
      </div>
      <div className="pm-actions">
        <button className="pm-btn pm-primary" type="button" onClick={() => {
          if (keepArtistName(check.terms[0])) router.push("/tools/release-check#metadata")
          else setTransferError(true)
        }}>К подготовке релиза <ArrowRight size={17} aria-hidden /></button>
        <CopyButton value={check.terms[0]}>Скопировать имя</CopyButton>
      </div>
      {transferError && <p className="pm-error" role="alert">Перенос недоступен. Скопируйте имя и вставьте в поле артиста вручную.</p>}
    </section>}
  </div>
}
