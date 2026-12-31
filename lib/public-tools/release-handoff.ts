import type { TrackDraftPatch } from "@/components/cabinet/upload/track-metadata-fields"
import type { CoverAiLevel } from "@/lib/cover-ai-level"
import type { ReleaseKind } from "@/lib/releases"

export interface ReleaseHandoff {
  audio?: File
  cover?: File
  artistName?: string
  title?: string
  releaseDate?: string
  kind?: ReleaseKind
  coverCreatedWithAi?: CoverAiLevel
  track?: TrackDraftPatch
  /** Задаётся только при создании нового черновика из этой формы. */
  releaseId?: string
}

const database = "parallax-tools"
const storeName = "transfers"
const releaseKey = "parallax.release-transfer"
const snippetKey = "parallax.snippet-transfer"
const ttl = 30 * 60 * 1000

// Файлы остаются в браузере. В sessionStorage хранится только случайный ключ вкладки.
async function withTransferStore<T>(action: (store: IDBObjectStore) => IDBRequest<T>, replacing?: string): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(database, 1)
    open.onupgradeneeded = () => {
      open.result.createObjectStore(storeName).createIndex("expires", "expires")
    }
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite")
      const store = tx.objectStore(storeName)
      const now = Date.now()
      const expired = store.index("expires").getAllKeys(IDBKeyRange.upperBound(now))
      expired.onsuccess = () => {
        // put уже стоит в очереди. Нельзя следом удалить только что обновлённую запись.
        for (const id of expired.result) if (id !== replacing) store.delete(id)
      }
      const request = action(store)
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

async function save(key: string, value: ReleaseHandoff | File) {
  const id = sessionStorage.getItem(key) || crypto.randomUUID()
  sessionStorage.setItem(key, id)
  await withTransferStore((store) => store.put({ value, expires: Date.now() + ttl }, id), id)
}

async function read<T>(key: string): Promise<T | null> {
  const id = sessionStorage.getItem(key)
  if (!id) return null
  const record = await withTransferStore((store) => store.get(id))
  if (!record || record.expires <= Date.now()) {
    sessionStorage.removeItem(key)
    return null
  }
  return record.value
}

async function clear(key: string) {
  const id = sessionStorage.getItem(key)
  if (!id) return
  await withTransferStore((store) => store.delete(id))
  sessionStorage.removeItem(key)
}

export const saveReleaseHandoff = (value: ReleaseHandoff) => save(releaseKey, value)
export const readReleaseHandoff = () => read<ReleaseHandoff>(releaseKey)
export const clearReleaseHandoff = () => clear(releaseKey)

export const saveSnippetHandoff = (audio: File) => save(snippetKey, audio)
export const readSnippetHandoff = () => read<File>(snippetKey)
export const clearSnippetHandoff = () => clear(snippetKey)
