import { readFile } from "node:fs/promises"
import { join } from "node:path/posix"

const requiredBytes = 3 * 1024 ** 3

// Check the worker's own cgroup, shared by Node, Chromium and FFmpeg.
export async function verifyRenderLimits(): Promise<void> {
  if (process.platform !== "linux") throw new Error("Серверный рендер требует Linux и cgroup v2.")

  const membership = await readFile("/proc/self/cgroup", "utf8")
  const group = membership.match(/^0::(\/[^\n]*)$/m)?.[1]
  if (!group || group.split("/").includes("..")) throw new Error("Не удалось определить cgroup v2 воркера.")

  // With a private cgroup namespace the container's own limits are at the mount root.
  const readLimit = async (name: string) => (await readFile(join("/sys/fs/cgroup", group, name), "utf8")).trim()
  const [cpu, memory, swap] = await Promise.all(["cpu.max", "memory.max", "memory.swap.max"].map(readLimit))
  const quota = cpu.match(/^([1-9]\d*)\s+([1-9]\d*)$/)
  if (!quota || !Number.isSafeInteger(Number(quota[1])) || Number(quota[1]) !== 2 * Number(quota[2])) {
    throw new Error("Воркеру требуется общая квота 2 vCPU.")
  }
  if (memory !== String(requiredBytes) || swap !== "0") {
    throw new Error("Воркеру требуется лимит 3 ГиБ памяти с отключённым swap.")
  }
}
