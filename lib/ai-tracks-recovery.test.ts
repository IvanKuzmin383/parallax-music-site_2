import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import path from "node:path"
import test from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { applyMigrations } from "./db"
import { closePool, getPool, queryOne, withTransaction } from "./database"
import { applyAiTracksPayment } from "./ai-tracks-billing"
import { failAiTracksJob, syncAiTracksJobWithProvider } from "./ai-tracks-settle"
import { aiTracksDownloadWavPath, ensureAiTracksWavFile } from "./ai-tracks-wav"

test("Восстановление генерации после остановки процесса без повторной платной отправки", async t => {
  const saved = process.env
  const root = await mkdtemp(path.join(process.cwd(), "_tmp_qa_tracks_"))
  process.env = {
    NODE_ENV: "test", DATABASE_URL: "postgresql://test@127.0.0.1:1/isolated",
    AI_TRACKS_API_KEY: "test", AI_TRACKS_GENERATION_ENABLED: "1", UPLOADS_STORAGE_ROOT: root,
  }
  const db = await PGlite.create({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    await db.close()
    process.env = saved
    assert.equal(path.dirname(root), process.cwd())
    assert.ok(path.basename(root).startsWith("_tmp_qa_tracks_"))
    await rm(root, { recursive: true, force: true })
  })
  const run = async (sql: string, values: unknown[] = []) => {
    const result = values.length ? await db.query(sql, values) : (await db.exec(sql)).at(-1)!
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
  }
  t.mock.method(getPool(), "query", run)
  t.mock.method(getPool(), "connect", async () => ({ query: run, release() {} }))
  const audio = "https://example.invalid/result"
  const silence = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i",
    "anullsrc=r=44100:cl=stereo", "-t", "1", "-f", "mp3", "pipe:1"], { windowsHide: true })
  const data = silence.status === 0 ? silence.stdout : Buffer.alloc(2048)
  const network = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.method ?? "GET", "GET")
    if (String(url) === audio) return new Response(data)
    assert.equal(new URL(url).searchParams.get("taskId"), "known")
    return Response.json({ code: 200, data: { status: "SUCCESS", response: {
      sunoData: [{ audio_url: audio, title: "test" }],
    } } })
  })
  await applyMigrations()
  await db.exec(`
    INSERT INTO cabinet_users(id, email, password_hash, created_at, wallet_balance)
      VALUES ('owner', 'owner@example.invalid', '-', NOW(), 100);
    INSERT INTO ai_tracks_jobs(id,user_id,idempotency_key,status,mode,settings_json,provider,model_id,cost_attempts,external_task_id)
      VALUES ('dispatch','owner','a','QUEUED','simple','{}','test','test',30,NULL),
             ('transfer','owner','b','TRANSFERRING','simple','{}','test','test',30,'known');
  `)
  for (const jobId of ["dispatch","transfer"]) {
    await withTransaction(client => applyAiTracksPayment(client, "service_payment", { jobId, userId: "owner", priceRub: 30 }))
    await syncAiTracksJobWithProvider(jobId, "owner")
  }
  const balance = async () => Number((await queryOne("SELECT wallet_balance FROM cabinet_users WHERE id = 'owner'"))?.wallet_balance)
  assert.equal(await balance(), 40)
  await db.exec("UPDATE ai_tracks_jobs SET updated_at = NOW() - INTERVAL '31 minutes'")
  await syncAiTracksJobWithProvider("dispatch", "another")
  await syncAiTracksJobWithProvider("transfer", "another")
  assert.equal(await balance(), 40)
  await syncAiTracksJobWithProvider("dispatch", "owner")
  await syncAiTracksJobWithProvider("dispatch", "owner")
  assert.equal(await balance(), 70)
  assert.equal((await queryOne("SELECT status FROM ai_tracks_jobs WHERE id = 'dispatch'"))?.status, "FAILED")
  await failAiTracksJob({ jobId: "transfer", userId: "owner", message: "late", lease: "expired" })
  assert.equal(await balance(), 70)
  assert.equal(network.mock.callCount(), 0)
  await syncAiTracksJobWithProvider("transfer", "owner")
  await syncAiTracksJobWithProvider("transfer", "owner")
  assert.equal(network.mock.callCount(), 2)
  assert.equal((await queryOne("SELECT status FROM ai_tracks_jobs WHERE id = 'transfer'"))?.status, "SUCCEEDED")
  const row = await queryOne<{ audio_storage_key: string }>("SELECT audio_storage_key FROM ai_tracks_results WHERE job_id = 'transfer'")
  assert.ok(row)
  const file = path.join(root, row.audio_storage_key)
  assert.deepEqual(await readFile(file), data)
  // Дожидаемся окончания фонового конвертера перед удалением тестовой папки.
  const wav = await ensureAiTracksWavFile({ sourcePath: file, destPath: aiTracksDownloadWavPath(file), format: "mp3" })
  assert.equal(await balance(), 70)
  if (silence.status === 0) assert.ok(wav.ok)
  assert.equal((await db.query("SELECT * FROM cabinet_balance_transactions")).rows.length, 3)
})
