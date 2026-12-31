import fs from "node:fs/promises"
import path from "node:path"
import { getKycBasePath } from "../kyc-storage"
import { getUploadsBasePath } from "../tracks"

export type DiskHealth = {
  kind: "app" | "uploads" | "kyc" | "database"
  freePercent: number | null
  freeBytes: number | null
  /** Процент свободных inode. Некоторые файловые системы их не учитывают. */
  inodesPercent: number | null
}

type DiskRoot = {
  kind: DiskHealth["kind"]
  resolve: () => string | Promise<string>
  createdOnDemand?: boolean
}

function freePercent(available: number, total: number): number | null {
  if (!Number.isSafeInteger(total) || total <= 0 ||
      !Number.isSafeInteger(available) || available < 0 || available > total) return null
  return (available / total) * 100
}

async function directory(root: DiskRoot) {
  let location = await root.resolve()
  if (!path.isAbsolute(location) || /^[/\\]{2}/.test(location)) throw new Error("Invalid storage root")

  // До первой загрузки штатного каталога может ещё не быть. Для явно
  // настроенного тома подмена его родительским диском недопустима.
  const localData = path.join(process.cwd(), "data")
  for (;;) {
    try {
      const entry = await fs.stat(location)
      if (!entry.isDirectory()) throw new Error("Storage is not a directory")
      return { location, device: entry.dev }
    } catch (error) {
      if (!root.createdOnDemand || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error
      const parent = path.dirname(location)
      if (parent === location || (parent !== localData && parent !== "/data" && location !== localData)) {
        throw error
      }
      location = parent
    }
  }
}

/** Проверяет каждое хранилище, но сообщает об одном томе только один раз. */
export async function inspectDiskRoots(roots: DiskRoot[]): Promise<DiskHealth[]> {
  const reported = new Set<number>()
  const rows: DiskHealth[] = []
  for (const root of roots) {
    const { kind } = root
    try {
      const { location, device } = await directory(root)
      const stats = await fs.statfs(location)
      // bavail исключает блоки, зарезервированные для суперпользователя.
      const percent = freePercent(stats.bavail, stats.blocks)
      if (percent === null || !Number.isSafeInteger(stats.bsize) || stats.bsize <= 0) {
        throw new Error("Invalid disk counters")
      }
      if (Number.isSafeInteger(device) && device > 0) {
        if (reported.has(device)) continue
        reported.add(device)
      }
      rows.push({
        kind,
        freePercent: percent,
        freeBytes: stats.bavail * stats.bsize,
        inodesPercent: freePercent(stats.ffree, stats.files),
      })
    } catch {
      // Ошибки ОС могут содержать путь к закрытым файлам.
      rows.push({ kind, freePercent: null, freeBytes: null, inodesPercent: null })
    }
  }
  return rows
}

export async function readDiskHealth(): Promise<DiskHealth[]> {
  const roots: DiskRoot[] = [
    { kind: "app", resolve: () => process.cwd() },
    {
      kind: "uploads",
      resolve: getUploadsBasePath,
      createdOnDemand: process.env.AMVERA_DATA_PATH !== "true" && process.env.USE_AMVERA_DATA !== "true",
    },
    { kind: "kyc", resolve: getKycBasePath, createdOnDemand: !process.env.KYC_STORAGE_ROOT?.trim() },
  ]
  const database = process.env.MONITOR_DB_DISK_PATH?.trim()
  if (database) roots.push({ kind: "database", resolve: () => database })
  return inspectDiskRoots(roots)
}
