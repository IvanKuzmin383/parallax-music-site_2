import test from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { promises as fs } from "node:fs"
import { getPool, closePool } from "./database"
import { getUploadsBasePath } from "./tracks"
import { removeUploadDraftFiles, type UploadDraft } from "./upload-drafts"

test("removeUploadDraftFiles removes audio and cover from drafts directory", async t => {
  const originalCwd = process.cwd()
  const tempRoot = await fs.mkdtemp(path.join(originalCwd, "_tmp_test_draft_cleanup_"))
  const saved = process.env

  try {
    process.env = { NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated" }
    t.mock.method(getPool(), "query", async () => ({ rows: [] }))
    process.chdir(tempRoot)
    const access = t.mock.method(fs, "access", async () => { throw Object.assign(new Error("Нет общего хранилища"), { code: "ENOENT" }) })
    assert.equal(await getUploadsBasePath(), path.join(tempRoot, "data", "uploads"))
    access.mock.restore()
    const draftsDir = path.join(tempRoot, "data", "uploads", "upload-drafts")
    await fs.mkdir(draftsDir, { recursive: true })

    const audioRelPath = "single-audio.wav"
    const coverRelPath = "single-cover.jpg"
    const albumTrackRelPath = "album-track.wav"

    await fs.writeFile(path.join(draftsDir, audioRelPath), "audio")
    await fs.writeFile(path.join(draftsDir, coverRelPath), "cover")
    await fs.writeFile(path.join(draftsDir, albumTrackRelPath), "album-audio")

    const draft: UploadDraft = {
      id: "draft-id",
      userId: "artist@example.com",
      kind: "album",
      status: "collecting",
      payload: {
        addons: {},
        albumTracks: [{ audioRelPath: albumTrackRelPath }],
      },
      audioRelPath,
      coverRelPath,
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    await removeUploadDraftFiles(draft)

    await assert.rejects(fs.access(path.join(draftsDir, audioRelPath)))
    await assert.rejects(fs.access(path.join(draftsDir, coverRelPath)))
    await assert.rejects(fs.access(path.join(draftsDir, albumTrackRelPath)))
  } finally {
    process.chdir(originalCwd)
    process.env = saved
    await closePool()
    assert.equal(path.dirname(tempRoot), originalCwd)
    assert.ok(path.basename(tempRoot).startsWith("_tmp_test_draft_cleanup_"))
    await fs.rm(tempRoot, { recursive: true, force: true })
  }
})
