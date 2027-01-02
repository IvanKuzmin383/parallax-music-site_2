import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import versions from "../data/legal-archive/versions.json"

export const LEGAL_ARCHIVE_PATH = "/legal-archive"
export const LEGAL_DOCUMENTS = [
  { key: "offer", title: "Оферта на дистрибуцию", path: "/offer", file: "public-offer.md" },
  { key: "promotion", title: "Оферта на продвижение", path: "/offer/promotion", file: "promotion-offer.md" },
  { key: "playlist", title: "Оферта на размещение в плейлистах", path: "/offer/playlist", file: "playlist-placement-offer.md" },
  { key: "terms", title: "Условия использования", path: "/terms", file: "terms-of-use.md" },
  { key: "privacy", title: "Политика конфиденциальности", path: "/privacy", file: "privacy-policy.md" },
  { key: "personal-data-consent", title: "Согласие на обработку персональных данных", path: "/personal-data-consent", file: "personal-data-consent.md" },
  { key: "cookies", title: "Политика использования файлов cookie", path: "/cookies", file: "cookie-policy.md" },
] as const satisfies readonly { key: string; title: string; path: string; file: keyof typeof versions }[]

export type LegalDocument = typeof LEGAL_DOCUMENTS[number]
export type LegalDocumentKey = LegalDocument["key"]

export function sha256Buffer(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex")
}

// Git хранит Markdown с LF. Для проверки акцепта по-прежнему хешируем исходные байты.
export function snapshotBytes(bytes: Buffer): Buffer {
  const text = bytes.toString("utf8")
  if (!text.trim() || !Buffer.from(text).equals(bytes)) throw new Error("Нужен непустой документ UTF-8")
  return Buffer.from(text.replace(/\r\n/g, "\n"))
}

export function snapshotPath(hash: string): string {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Некорректная контрольная сумма редакции")
  return `data/legal-archive/${hash}.md`
}

export function readSnapshot(hash: string): Buffer {
  const bytes = readFileSync(path.join(process.cwd(), snapshotPath(hash)))
  if (sha256Buffer(bytes) !== hash) throw new Error(`Изменён сохранённый документ ${hash}`)
  return bytes
}

// Список пополняется с конца. В адресах нет зависящих от порядка номеров или неоднозначных дат.
export function legalEditions(doc: LegalDocument) {
  const hashes = versions[doc.file]
  if (!hashes.length || new Set(hashes.map(hash => hash.slice(0, 16))).size !== hashes.length) {
    throw new Error(`Проверьте список редакций ${doc.file}`)
  }
  return hashes.map((hash, index) => {
    const id = hash.slice(0, 16)
    return {
      doc, hash, id,
      number: index + 1,
      current: index === hashes.length - 1,
      href: `${LEGAL_ARCHIVE_PATH}/${doc.key}/${id}`,
    }
  }).reverse()
}

export type LegalEdition = ReturnType<typeof legalEditions>[number]

export function findLegalEdition(key: string, id: string): LegalEdition | undefined {
  const doc = LEGAL_DOCUMENTS.find(item => item.key === key)
  return doc && legalEditions(doc).find(edition => edition.id === id)
}

export function legalDocument(key: LegalDocumentKey): LegalDocument {
  const doc = LEGAL_DOCUMENTS.find(item => item.key === key)
  if (!doc) throw new Error("Документ не найден")
  return doc
}

export function currentLegalEdition(key: LegalDocumentKey): LegalEdition {
  return legalEditions(legalDocument(key))[0]
}

export function readLegalEdition(edition: LegalEdition): string {
  const saved = readSnapshot(edition.hash)
  if (!edition.current) return saved.toString("utf8")

  const file = edition.doc.file
  const current = readFileSync(path.join(process.cwd(), "data", file))
  if (!snapshotBytes(current).equals(saved)) {
    throw new Error(`Нет сохранённой редакции ${file}. Проверьте текст и выполните pnpm legal:snapshot ${file}`)
  }
  return current.toString("utf8")
}

export function legalEditionDate(content: string): string | null {
  return content.slice(0, 500).match(/^(?:Последняя редакция:|Редакция от)[ \t]+([^\r\n]+)/im)?.[1]?.trim() ?? null
}

// Исторический журнал содержит полный хеш файла со своего сервера, включая окончания строк.
// Не подбираем «ближайшую» редакцию по дате, если точного соответствия нет.
let offerIndex: Map<string, LegalEdition> | undefined
export function archivedOfferByHash(hash: string): LegalEdition | undefined {
  if (!offerIndex) {
    const index = new Map<string, LegalEdition>()
    for (const edition of legalEditions(legalDocument("offer"))) {
      const text = readSnapshot(edition.hash).toString("utf8")
      index.set(edition.hash, edition)
      index.set(sha256Buffer(Buffer.from(text.replace(/\n/g, "\r\n"))), edition)
    }
    offerIndex = index
  }
  return offerIndex.get(hash)
}
