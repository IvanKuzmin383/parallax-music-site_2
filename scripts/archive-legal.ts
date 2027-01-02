import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import versions from "../data/legal-archive/versions.json"
import { LEGAL_DOCUMENTS, legalEditions, readSnapshot, sha256Buffer, snapshotBytes, snapshotPath } from "../lib/legal-archive"

const doc = LEGAL_DOCUMENTS.find(item => item.file === process.argv[2])
if (!doc || process.argv.length !== 3) {
  throw new Error("Укажите один файл из реестра, например pnpm legal:snapshot public-offer.md")
}

const editions = legalEditions(doc)
for (const edition of editions) readSnapshot(edition.hash)
const bytes = snapshotBytes(readFileSync(path.join("data", doc.file)))
const hash = sha256Buffer(bytes)
if (hash === editions[0].hash) {
  console.log(`Текст ${doc.file} уже сохранён`)
} else {
  if (editions.some(item => item.id === hash.slice(0, 16))) {
    throw new Error("Такой идентификатор редакции уже есть в архиве. Проверьте изменения.")
  }
  const file = snapshotPath(hash)
  try {
    writeFileSync(file, bytes, { flag: "wx" })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    readSnapshot(hash)
  }
  versions[doc.file].push(hash)
  writeFileSync("data/legal-archive/versions.json", JSON.stringify(versions, null, 2) + "\n")
  console.log(`Сохранена редакция ${doc.file} в ${file}`)
}
