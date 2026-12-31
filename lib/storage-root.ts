import fs from "node:fs/promises"
import path from "node:path"

type Directory = { path: string; identity?: string }
type Storage = "kyc" | "uploads"

// Оба хранилища исторически используют один и тот же /data или data проекта.
// После выбора не переключаемся между ними до перезапуска процесса.
let data: Promise<Directory> | undefined

async function selectData(): Promise<Directory> {
  if (process.env.AMVERA_DATA_PATH !== "true" && process.env.USE_AMVERA_DATA !== "true") {
    try {
      await fs.access("/data")
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
      return { path: path.join(process.cwd(), "data") }
    }
  }
  return { path: "/data" }
}

async function checkDirectory(dir: Directory, required: boolean, marker?: string) {
  const stat = await fs.stat(dir.path, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" && !required && !dir.identity) return null
    throw error
  })
  if (!stat) return
  const identity = `${stat.dev}:${stat.ino}`
  if (!stat.isDirectory() || (dir.identity && dir.identity !== identity)) throw new Error("Storage directory changed")
  if (marker) await checkMarker(dir.path, marker)
  dir.identity = identity
}

async function checkMarker(root: string, expected: string) {
  const marker = path.join(root, ".parallax-storage-id")
  const stat = await fs.lstat(marker)
  if (!stat.isFile() || stat.size > 256 || (await fs.readFile(marker, "utf8")).trim() !== expected) {
    throw new Error("Storage marker mismatch")
  }
}

/** Ничего не создаёт. Для защиты после перезапуска оператор может привязать
 * каталог к заранее размещённому маркеру на соответствующем томе. */
export function storageRoot(kind: Storage) {
  let root: Directory | undefined
  return async function resolve(mustExist = false): Promise<string> {
    const configured = process.env[`${kind.toUpperCase()}_STORAGE_ROOT`]?.trim()
    const marker = process.env[`${kind.toUpperCase()}_STORAGE_ID`]?.trim()
    try {
      let location = configured
      if (!location) {
        data ??= selectData().catch(error => {
          data = undefined
          throw error
        })
        const parent = await data
        await checkDirectory(parent, parent.path === "/data")
        location = parent.path === "/data" ? path.posix.join("/data", kind) : path.join(parent.path, kind)
      }
      if (!path.isAbsolute(location) || (root && root.path !== location)) throw new Error("Invalid storage root")
      root ??= { path: location }
      await checkDirectory(root, mustExist || Boolean(configured || marker), marker)
      return location
    } catch {
      // Не отдаём наверх ENOENT тома как признак отсутствия отдельного файла.
      throw new Error(kind === "kyc" ? "KYC storage is unavailable" : "Uploads storage is unavailable")
    }
  }
}
