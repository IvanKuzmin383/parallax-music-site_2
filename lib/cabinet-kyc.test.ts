import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import {
  deleteKycDocumentFile,
  toAdminKycApplication,
  type CabinetKycApplication,
} from "./cabinet-kyc"

const key = "test-user/test-application/document.bin"

test("KYC only acknowledges a removed file or verified absence on available storage", async (t) => {
  const previous = process.env.KYC_STORAGE_ROOT
  const base = path.resolve("mock-kyc-storage")
  process.env.KYC_STORAGE_ROOT = base
  t.after(() => {
    if (previous === undefined) delete process.env.KYC_STORAGE_ROOT
    else process.env.KYC_STORAGE_ROOT = previous
  })

  const logs = t.mock.method(console, "error", () => {})
  const stat = t.mock.method(fs, "stat", async () => ({ isDirectory: () => true }))
  const removeDir = t.mock.method(fs, "rmdir", async () => {})
  const unlink = t.mock.method(fs, "unlink", async () => {
    throw Object.assign(new Error(key), { code: "EACCES" })
  })
  assert.equal(await deleteKycDocumentFile(key), false)
  assert.equal(removeDir.mock.callCount(), 0)
  assert.equal(JSON.stringify(logs.mock.calls).includes(key), false)
  assert.equal(await deleteKycDocumentFile("../invalid/document.bin"), false)
  assert.equal(unlink.mock.callCount(), 1)

  unlink.mock.mockImplementation(async () => {})
  assert.equal(await deleteKycDocumentFile(key), true)
  assert.equal(unlink.mock.calls[1].arguments[0], path.join(base, key))
  unlink.mock.mockImplementation(async () => { throw Object.assign(new Error(), { code: "ENOENT" }) })
  assert.equal(await deleteKycDocumentFile(key), true)
  stat.mock.mockImplementation(async () => { throw Object.assign(new Error(), { code: "ENOENT" }) })
  assert.equal(await deleteKycDocumentFile(key), false)
  assert.equal(unlink.mock.callCount(), 3)
})

test("KYC pending cleanup is visible to staff without revealing a document or its key", () => {
  const row = {
    status: "approved",
    documentStorageKey: key,
    documentDeletedAt: null,
    passportSeries: "0000",
    passportNumber: "000000",
  } as CabinetKycApplication
  const result = toAdminKycApplication(row)
  assert.equal(result.hasDocument, false)
  assert.equal(result.documentCleanupPending, true)
  assert.equal(result.documentDeletedAt, null)
  assert.equal(result.passportSeries, null)
  assert.equal(result.passportNumber, null)
  assert.equal("documentStorageKey" in result, false)
  assert.equal(toAdminKycApplication({ ...row, status: "pending" }).hasDocument, true)
  assert.equal(toAdminKycApplication({ ...row, documentStorageKey: null, documentDeletedAt: "now" }).documentCleanupPending, false)
})
