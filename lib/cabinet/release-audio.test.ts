import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import test from "node:test"
import { audioRetentionEnd, inspectReleaseAudio } from "./release-audio"

test("Оригинал доступен минимум семь суток с выхода и пока владелец не убрал файл", async t => {
  const root = await mkdtemp(path.join(process.cwd(), "_tmp_release_audio_"))
  const saved = process.env
  process.env = { ...saved, UPLOADS_STORAGE_ROOT: root, UPLOADS_STORAGE_ID: "" }
  t.after(async () => {
    process.env = saved
    await rm(root, { recursive: true, force: true })
  })
  const releasedAt = "2026-02-01T10:30:45.000Z"
  const end = Date.parse("2026-02-08T10:30:45.000Z")
  assert.equal(audioRetentionEnd(releasedAt), end)
  assert.equal(audioRetentionEnd(), null)
  const release = { status: "released", releaseDate: "2025-11-01" }
  const audioRoot = path.join(root, "audio")
  const track = { ...release, id: "one", audioPath: path.join(audioRoot, "one.wav") }
  const second = { ...track, id: "two", audioPath: path.join(audioRoot, "two.wav") }
  const inspect = (now: number) => inspectReleaseAudio(release, [track, second], releasedAt, now)
  assert.equal((await inspect(end)).one.state, "unavailable", "Нет каталога")
  await mkdir(audioRoot)
  await writeFile(track.audioPath, "test")
  const before = await inspect(end - 1)
  assert.equal(before.two.state, "unavailable", "Старая плановая дата не сокращает срок")
  assert.deepEqual(before.one, { state: "available", retainUntil: new Date(end).toISOString() })
  const after = await inspect(end)
  assert.equal(after.two.state, "archived")
  assert.equal(after.one.state, "available", "Семь суток не отключают воспроизведение")
  assert.equal((await inspectReleaseAudio({ status: "on_moderation" }, [second], releasedAt, end)).two.state, "unavailable")
  assert.equal((await inspectReleaseAudio(null, [second], undefined, end)).two.state, "archived")
  assert.equal((await inspectReleaseAudio(null, [{ ...second, releaseDate: undefined }], undefined, end)).two.state, "unavailable")
  assert.equal((await inspectReleaseAudio(null, [{ ...second, audioPath: "" }], releasedAt, end)).two.state, "unavailable")
  process.env.UPLOADS_STORAGE_ID = "missing-volume"
  assert.equal((await inspect(end)).two.state, "unavailable", "Не выдаём сбой хранилища за архив")
})
