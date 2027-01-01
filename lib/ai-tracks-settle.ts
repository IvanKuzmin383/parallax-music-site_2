import crypto from "crypto"
import { promises as fs } from "fs"
import path from "path"
import { AI_TRACKS_PRICE_RUB } from "@/lib/ai-tracks-config"
import { applyAiTracksPayment } from "@/lib/ai-tracks-billing"
import { getAiTracksProvider } from "@/lib/ai-tracks-provider"
import { sanitizeRemoteMessage } from "@/lib/ai-tracks-remote"
import {
  clientQuery,
  queryOne,
  withTransaction,
} from "@/lib/database"
import { aiTracksDownloadWavPath, ensureAiTracksWavFile } from "@/lib/ai-tracks-wav"
import { getUploadsBasePath } from "@/lib/tracks"

type JobRow = {
  id: string
  user_id: string
  status: string
  cost_attempts: number
  external_task_id: string | null
}

export type SettleVariantInput = {
  index: number
  title: string
  audioUrl: string
  coverUrl?: string
  durationSec?: number
  format?: string
  externalId?: string
}

async function downloadToUploads(params: {
  remoteUrl: string
  storageKey: string
}): Promise<boolean> {
  const base = await getUploadsBasePath()
  const full = path.join(base, params.storageKey)
  const dir = path.dirname(full)
  await fs.mkdir(dir, { recursive: true })

  const res = await fetch(params.remoteUrl, { cache: "no-store", signal: AbortSignal.timeout(90_000) })
  if (!res.ok) return false
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.byteLength < 1000) return false
  await fs.writeFile(full, buf)
  return true
}

// Длительность больше сетевых таймаутов. Версия строки не позволяет
// опоздавшему процессу завершить или отменить уже перехваченную загрузку.
const stale = "updated_at < NOW() - INTERVAL '30 minutes'"
const version = "EXTRACT(EPOCH FROM updated_at)::text"

async function claimJob(jobId: string) {
  return queryOne<JobRow & { lease: string }>(
    `UPDATE ai_tracks_jobs SET status = 'TRANSFERRING', updated_at = NOW()
     WHERE id = ? AND external_task_id IS NOT NULL
       AND (status IN ('RUNNING', 'QUEUED', 'RECONCILING') OR (status = 'TRANSFERRING' AND ${stale}))
     RETURNING id, user_id, status, cost_attempts, external_task_id, ${version} AS lease`,
    [jobId]
  )
}

export async function failAiTracksJob(params: {
  jobId: string
  userId: string
  message: string
  code?: string
  priceRub?: number
  lease?: string
}): Promise<void> {
  await withTransaction(async (client) => {
    // Уведомление провайдера не должно отменять уже начатый перенос результата.
    const [updated] = await clientQuery<{ cost_attempts: number }>(
      client,
      `UPDATE ai_tracks_jobs
       SET status = 'FAILED', error_code = ?, error_message = ?, updated_at = NOW(), finished_at = NOW()
       WHERE id = ? AND user_id = ? AND status NOT IN ('SUCCEEDED', 'FAILED')
         AND ((status <> 'TRANSFERRING' AND ?::text IS NULL)
           OR (status = 'TRANSFERRING' AND ${version} = ?))
         AND (NOT ?::boolean OR (status = 'QUEUED' AND external_task_id IS NULL AND ${stale}
           AND NOT EXISTS (SELECT 1 FROM ai_tracks_results WHERE job_id = ai_tracks_jobs.id)))
       RETURNING cost_attempts`,
      [
        params.code || "failed",
        sanitizeRemoteMessage(params.message).slice(0, 500) || "Не удалось завершить генерацию",
        params.jobId,
        params.userId,
        params.lease ?? null,
        params.lease ?? null,
        params.code === "dispatch_timeout",
      ]
    )
    if (!updated) return
    await applyAiTracksPayment(client, "refund", {
      userId: params.userId,
      jobId: params.jobId,
      priceRub: Number(updated.cost_attempts) || params.priceRub || AI_TRACKS_PRICE_RUB,
    })
  })
}

export async function settleAiTracksJobSuccess(params: {
  jobId: string
  variants: SettleVariantInput[]
}): Promise<{ ok: boolean }> {
  const claimed = await claimJob(params.jobId)
  if (!claimed) return { ok: false }

  const priceRub = Number(claimed.cost_attempts) || AI_TRACKS_PRICE_RUB

  try {
    if (!params.variants.length) {
      await failAiTracksJob({
        jobId: claimed.id,
        lease: claimed.lease,
        userId: claimed.user_id,
        message: "Пустой результат генерации",
        code: "empty_result",
        priceRub,
      })
      return { ok: false }
    }

    for (const variant of params.variants) {
      const resultId = crypto.randomUUID()
      const audioKey = `ai-tracks/${claimed.user_id}/${claimed.id}/${variant.index}-${resultId}.mp3`
      const audioOk = await downloadToUploads({
        remoteUrl: variant.audioUrl,
        storageKey: audioKey,
      })
      if (!audioOk) {
        await failAiTracksJob({
          jobId: claimed.id,
          lease: claimed.lease,
          userId: claimed.user_id,
          message: "Не удалось сохранить аудио",
          code: "download_failed",
          priceRub,
        })
        return { ok: false }
      }

      // Прогрев WAV в фоне: иначе первый «Скачать WAV» долго крутит ffmpeg
      // и прокси рвёт соединение («Сайт недоступен» в браузере).
      void (async () => {
        try {
          const base = await getUploadsBasePath()
          const sourcePath = path.join(base, audioKey)
          const destPath = aiTracksDownloadWavPath(sourcePath)
          const prepared = await ensureAiTracksWavFile({
            sourcePath,
            format: variant.format || "mp3",
            destPath,
          })
          if (!prepared.ok) {
            console.warn("[ai-tracks-settle] wav prewarm failed", prepared.error)
          }
        } catch (err) {
          console.warn("[ai-tracks-settle] wav prewarm error", err)
        }
      })()

      let coverKey: string | null = null
      if (variant.coverUrl) {
        const ck = `ai-tracks/${claimed.user_id}/${claimed.id}/${variant.index}-${resultId}.jpg`
        const coverOk = await downloadToUploads({
          remoteUrl: variant.coverUrl,
          storageKey: ck,
        })
        if (coverOk) coverKey = ck
      }

      const saved = await withTransaction(async client => {
        const [owner] = await clientQuery(client,
          `SELECT id FROM ai_tracks_jobs WHERE id = ? AND status = 'TRANSFERRING' AND ${version} = ? FOR UPDATE`,
          [claimed.id, claimed.lease])
        if (!owner) return false
        await clientQuery(client,
          `INSERT INTO ai_tracks_results (
            id, job_id, user_id, variant_index, title, duration_sec,
            audio_storage_key, cover_storage_key, audio_format, is_favorite, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, ?, NOW())
          ON CONFLICT (job_id, variant_index) DO UPDATE SET
            title = EXCLUDED.title,
            duration_sec = EXCLUDED.duration_sec,
            audio_storage_key = EXCLUDED.audio_storage_key,
            cover_storage_key = EXCLUDED.cover_storage_key,
            audio_format = EXCLUDED.audio_format,
            metadata_json = EXCLUDED.metadata_json`,
          [
            resultId,
            claimed.id,
            claimed.user_id,
            variant.index,
            (variant.title || "Без названия").slice(0, 200),
            variant.durationSec ?? null,
            audioKey,
            coverKey,
            variant.format || "mp3",
            JSON.stringify({
              externalId: variant.externalId || null,
            }),
          ]
        )
        return true
      })
      if (!saved) return { ok: false }
    }

    const completed = await queryOne(
      `UPDATE ai_tracks_jobs
       SET status = 'SUCCEEDED', error_code = NULL, error_message = NULL,
           updated_at = NOW(), finished_at = NOW()
       WHERE id = ? AND status = 'TRANSFERRING' AND ${version} = ? RETURNING id`,
      [claimed.id, claimed.lease]
    )
    return { ok: Boolean(completed) }
  } catch (e) {
    console.error("[ai-tracks-settle] success path failed")
    await failAiTracksJob({
      jobId: claimed.id,
      lease: claimed.lease,
      userId: claimed.user_id,
      message: "Не удалось сохранить результат",
      code: "settle_error",
      priceRub,
    })
    return { ok: false }
  }
}

export async function settleAiTracksJobFromCallback(params: {
  externalTaskId: string
  success: boolean
  message?: string
  variants?: SettleVariantInput[]
}): Promise<void> {
  const job = await queryOne<JobRow>(
    `SELECT id, user_id, status, cost_attempts, external_task_id
     FROM ai_tracks_jobs WHERE external_task_id = ?`,
    [params.externalTaskId]
  )
  if (!job) return
  if (job.status === "SUCCEEDED" || job.status === "FAILED") return

  if (!params.success) {
    await failAiTracksJob({
      jobId: job.id,
      userId: job.user_id,
      message: params.message || "Не удалось завершить генерацию",
      code: "provider_failed",
      priceRub: Number(job.cost_attempts) || AI_TRACKS_PRICE_RUB,
    })
    return
  }

  await settleAiTracksJobSuccess({
    jobId: job.id,
    variants: params.variants || [],
  })
}

/** Poll внешнего статуса для активной задачи. */
export async function syncAiTracksJobWithProvider(jobId: string, userId: string): Promise<void> {
  const job = await queryOne<JobRow & { stale: boolean }>(
    `SELECT id, user_id, status, cost_attempts, external_task_id, ${stale} AS stale
     FROM ai_tracks_jobs WHERE id = ? AND user_id = ?`,
    [jobId, userId]
  )
  if (!job) return
  if (!job.external_task_id) {
    if (job.status === "QUEUED" && job.stale) {
      // Повторно отправлять платное задание нельзя. Возврат и смена статуса
      // атомарны, проводка требует совпадения с исходным списанием.
      await failAiTracksJob({
        jobId, userId, code: "dispatch_timeout",
        message: "Не удалось подтвердить запуск генерации. Средства возвращены на баланс.",
      })
    }
    return
  }
  if (job.status === "TRANSFERRING" ? !job.stale : !["QUEUED", "RUNNING", "RECONCILING"].includes(job.status)) return

  const provider = getAiTracksProvider()
  const status = await provider.getStatus(job.external_task_id)

  if (status.status === "succeeded") {
    await settleAiTracksJobSuccess({
      jobId: job.id,
      variants: status.variants,
    })
    return
  }

  if (status.status === "failed" && job.status !== "TRANSFERRING") {
    await failAiTracksJob({
      jobId: job.id,
      userId: job.user_id,
      message: status.message,
      code: "provider_failed",
      priceRub: Number(job.cost_attempts) || AI_TRACKS_PRICE_RUB,
    })
  }
}

export async function syncAiTracksJobsWithProvider(jobIds: string[], userId: string): Promise<void> {
  const unique = [...new Set(jobIds.filter(Boolean))]
  for (const id of unique) {
    try {
      await syncAiTracksJobWithProvider(id, userId)
    } catch {
      console.error("[ai-tracks-settle] sync failed")
    }
  }
}
