import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import test from "node:test"
import type { PoolClient } from "pg"
import {
  LEGAL_DOCUMENTS, archivedOfferByHash, currentLegalEdition, findLegalEdition, legalEditionDate,
  legalEditions, readLegalEdition, readSnapshot, sha256Buffer, snapshotBytes, snapshotPath,
} from "./legal-archive"
import { acceptsCurrentOffer, currentOffer, getOrCreateDocumentVersionId } from "./legal-acceptance"

// Постоянные ссылки на опубликованные тексты и исходные документы рабочей ветки.
// При выпуске следующей редакции эти ссылки должны остаться рабочими.
const originalLinks = {
  offer: ["283d398ced056be6", "f60c46f227618255"],
  terms: ["fc00ff0e020c3471", "3ce45a54b452daea"],
  privacy: ["985a40723b35a54c", "c5662f44192e6bcd"],
  "personal-data-consent": ["62c6cb1a64e84301", "1301ee8645b89a02"],
  cookies: ["b9b95e7e4bb38857", "4e41a0a8f9094b5d"],
  promotion: ["99689748b51201dc", "3babd67085cd5e22"],
  playlist: ["fb7048c0c6deb79b"],
}

test("реестр охватывает все документы, каждый текст совпадает с сохранённой редакцией", () => {
  assert.deepEqual(LEGAL_DOCUMENTS.map(doc => doc.file).sort(), readdirSync("data").filter(f => f.endsWith(".md")).sort())
  const files = new Set<string>()
  for (const doc of LEGAL_DOCUMENTS) {
    const editions = legalEditions(doc)
    assert.equal(editions.filter(edition => edition.current).length, 1)
    assert.deepEqual(editions[0], currentLegalEdition(doc.key))
    assert.equal(readLegalEdition(editions[0]), readFileSync("data/" + doc.file, "utf8"))
    for (const edition of editions) {
      files.add(edition.hash + ".md")
      assert.deepEqual(findLegalEdition(doc.key, edition.id), edition)
      assert.equal(sha256Buffer(snapshotBytes(Buffer.from(readLegalEdition(edition)))), edition.hash)
    }
  }
  assert.deepEqual([...files].sort(), readdirSync("data/legal-archive").filter(f => f.endsWith(".md")).sort())
})

test("исходные ссылки сохраняются, незнакомая редакция не подменяется действующей", () => {
  for (const [key, ids] of Object.entries(originalLinks)) {
    ids.forEach((id, index) => {
      const found = findLegalEdition(key, id)
      assert.equal(found?.href, `/legal-archive/${key}/${id}`)
      assert.equal(found.number, index + 1)
    })
  }
  assert.equal(findLegalEdition("offer", "2026-08-24"), undefined)
  assert.equal(findLegalEdition("terms", originalLinks.offer[0]), undefined)
  assert.equal(findLegalEdition("../offer", originalLinks.offer[0]), undefined)
  assert.throws(() => readSnapshot("../public-offer"))
  assert.equal(legalEditionDate("## Документ без даты"), null)
})

test("совпадение дат не объединяет тексты оферты и не даёт права принять старую", () => {
  const [first, second] = originalLinks.offer.map(id => readLegalEdition(findLegalEdition("offer", id)!))
  assert.equal(legalEditionDate(first), "24 августа 2026 года")
  assert.equal(legalEditionDate(second), legalEditionDate(first))
  assert.notEqual(first, second)
  const old = findLegalEdition("offer", originalLinks.offer[0])!
  assert.throws(() => readLegalEdition({ ...old, current: true }), /Нет сохранённой редакции/)
  assert.equal(acceptsCurrentOffer(true, old.hash), false)
  assert.equal(archivedOfferByHash("unknown"), undefined)
  assert.equal(archivedOfferByHash(old.id), undefined)
  assert.equal(archivedOfferByHash(old.hash)?.href, old.href)
})

test("поиск в архиве учитывает CRLF, проверка согласия требует точного хеша файла", () => {
  const edition = currentLegalEdition("offer")
  const saved = readSnapshot(edition.hash)
  const windows = Buffer.from(saved.toString().replace(/\n/g, "\r\n"))
  assert.notEqual(sha256Buffer(windows), edition.hash)
  assert.deepEqual(snapshotBytes(windows), saved)
  const actual = currentOffer()
  for (const hash of [edition.hash, sha256Buffer(windows)]) {
    assert.equal(archivedOfferByHash(hash)?.href, edition.href)
    assert.equal(acceptsCurrentOffer(true, hash), hash === actual.hash)
  }
})

test("новый акцепт ссылается на сохранённый текст, существующая запись не переписывается", async () => {
  const edition = currentLegalEdition("offer")
  let inserts = 0
  const client = {
    async query(sql: string, values: unknown[]) {
      if (sql.includes("SELECT id FROM legal_document_versions")) {
        return { rows: inserts ? [{ id: "v1" }] : [] }
      }
      assert.match(sql, /INSERT INTO legal_document_versions/)
      assert.equal(values[3], currentOffer().hash)
      assert.equal(values[4], snapshotPath(edition.hash))
      inserts++
      return { rowCount: 1 }
    },
  } as unknown as PoolClient
  assert.equal(await getOrCreateDocumentVersionId(client), "v1")
  assert.equal(await getOrCreateDocumentVersionId(client), "v1")
  assert.equal(inserts, 1)
})
