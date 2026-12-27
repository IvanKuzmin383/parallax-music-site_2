import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import test from "node:test"
import { inspectDiskRoots } from "./disks"

const counters = { bsize: 4096, blocks: 100, bfree: 30, bavail: 25, files: 1000, ffree: 50 }
const app = path.resolve("synthetic-app")
const storage = path.resolve("synthetic-storage")
const database = path.resolve("synthetic-database")
const unavailable = { freePercent: null, freeBytes: null, inodesPercent: null }

test("диск учитывает доступные процессу блоки и свободные inode, общий том показан один раз", async (t) => {
  t.mock.method(fs, "stat", async (location: string) => ({
    dev: location === database ? 2 : 1,
    isDirectory: () => true,
  }))
  t.mock.method(fs, "statfs", async (location: string) =>
    location === database ? { ...counters, bavail: 0, ffree: 0 } : counters)
  const rows = await inspectDiskRoots([
    { kind: "app", resolve: () => app },
    { kind: "uploads", resolve: () => storage },
    { kind: "database", resolve: () => database },
  ])
  assert.deepEqual(rows, [
    { kind: "app", freePercent: 25, freeBytes: 102400, inodesPercent: 5 },
    { kind: "database", freePercent: 0, freeBytes: 0, inodesPercent: 0 },
  ])
})

test("отсутствие счётчиков inode не означает исчерпания диска", async (t) => {
  t.mock.method(fs, "stat", async () => ({ dev: 0, isDirectory: () => true }))
  t.mock.method(fs, "statfs", async () => ({ ...counters, files: 0, ffree: 0 }))
  assert.deepEqual(await inspectDiskRoots([{ kind: "app", resolve: () => app }]), [
    { kind: "app", freePercent: 25, freeBytes: 102400, inodesPercent: null },
  ])
})

test("отказ одного корня не маскируется общим томом и не раскрывает путь", async (t) => {
  const stat = t.mock.method(fs, "stat", async () => ({ dev: 1, isDirectory: () => true }))
  t.mock.method(fs, "statfs", async (location: string) => {
    if (location === storage) throw new Error(location)
    return counters
  })
  const rows = await inspectDiskRoots([
    { kind: "app", resolve: () => app },
    { kind: "uploads", resolve: () => storage },
    { kind: "kyc", resolve: async () => { throw new Error(storage) } },
    { kind: "database", resolve: () => "relative-path" },
  ])
  assert.equal(stat.mock.callCount(), 2)
  assert.deepEqual(rows, [
    { kind: "app", freePercent: 25, freeBytes: 102400, inodesPercent: 5 },
    { kind: "uploads", ...unavailable },
    { kind: "kyc", ...unavailable },
    { kind: "database", ...unavailable },
  ])
})

test("до первой загрузки проверяется родитель, для настроенного пути подмена запрещена", async (t) => {
  const local = path.join(process.cwd(), "data", "uploads")
  t.mock.method(fs, "stat", async (location: string) => {
    if (location === local) throw Object.assign(new Error(location), { code: "ENOENT" })
    return { dev: 1, isDirectory: () => true }
  })
  const statfs = t.mock.method(fs, "statfs", async (_location: string) => counters)
  const rows = await inspectDiskRoots([
    { kind: "uploads", resolve: () => local, createdOnDemand: true },
    { kind: "database", resolve: () => local },
  ])
  assert.deepEqual(rows, [
    { kind: "uploads", freePercent: 25, freeBytes: 102400, inodesPercent: 5 },
    { kind: "database", ...unavailable },
  ])
  assert.equal(statfs.mock.callCount(), 1)
  assert.equal(statfs.mock.calls[0].arguments[0], path.dirname(local))
})
