import { promises as fs } from "node:fs"
import path from "node:path"
import { getUploadsBasePath } from "./tracks"

function checkSegment(value: string) {
  if (!value || value === "." || value === ".." || /[\\/:\x00-\x1f]/.test(value) || /[. ]$/.test(value)) {
    throw new Error("INVALID_MASTERING_PATH")
  }
}

/** Чтение и очистка не создают каталог на месте отключённого тома. */
export async function getMasteringStorageDir(userId: string): Promise<string> {
  checkSegment(userId)
  return path.join(await getUploadsBasePath(), "tools-mastering", userId)
}

export function masteringWavPath(dir: string, storageName: string): string {
  checkSegment(storageName)
  if (!/\.wav$/i.test(storageName)) throw new Error("INVALID_MASTERING_FILE")
  return path.join(dir, storageName)
}

async function checkDirectory(dir: string) {
  const stat = await fs.lstat(dir, { bigint: true })
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("UNSAFE_MASTERING_DIRECTORY")
  return stat
}

export async function masteringVolumeId(dir: string): Promise<string> {
  await checkDirectory(path.dirname(dir))
  const stat = await checkDirectory(dir)
  return `${await fs.realpath(dir)}:${stat.dev}:${stat.ino}`
}

/** Создание разрешено только для новой загрузки. */
export async function prepareMasteringStorage(userId: string) {
  const dir = await getMasteringStorageDir(userId)
  const root = path.dirname(dir)
  await fs.mkdir(root, { recursive: true })
  await checkDirectory(root)
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  return { dir, volume: await masteringVolumeId(dir) }
}
