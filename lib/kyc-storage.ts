import fs from "node:fs/promises"
import path from "node:path"

/** Определяет корень хранилища без создания каталогов и чтения документов. */
export async function getKycBasePath(): Promise<string> {
  const configured = process.env.KYC_STORAGE_ROOT?.trim()
  if (configured) {
    if (!path.isAbsolute(configured) || !(await fs.stat(configured)).isDirectory()) {
      throw new Error("KYC storage is unavailable")
    }
    return configured
  }
  try {
    await fs.access("/data")
    return path.posix.join("/data", "kyc")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    return path.join(process.cwd(), "data", "kyc")
  }
}
