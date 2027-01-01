import { z } from "zod"

const count = z.number().int().nonnegative()
const percent = z.number().min(0).max(100).nullable()
const date = z.string().datetime()

export const cronNames = [
  "notifications", "ai-mastering-cleanup", "kyc-cleanup", "upload-drafts-cleanup", "subscription-billing",
] as const
export type CronName = typeof cronNames[number]

// Только показатели. Не передавать пути, сведения о клиентах, тексты ошибок и содержимое очереди.
export const snapshotSchema = z.object({
  version: z.literal(1),
  at: count,
  maintenance: z.boolean(),
  stageBillingOff: z.boolean().optional(),
  workQueues: z.object({ stalledTracks: count, overdueDrafts: count }).nullable().optional(),
  missingAutopayCalendarYear: z.number().int().min(1000).max(9999).nullable().optional(),
  database: z.boolean(),
  disks: z.array(z.object({
    kind: z.enum(["app", "uploads", "kyc", "database"]),
    freePercent: percent,
    freeBytes: count.nullable(),
    inodesPercent: percent,
  })).min(1).max(4).nullable(),
  crons: z.array(z.object({
    name: z.enum(cronNames), lastRun: date, lastSuccess: date.nullable(), failed: z.boolean(),
  })).max(cronNames.length).nullable(),
  notifications: z.object({ failed: count, delayed: count, forms: count, ready: count }).nullable(),
  payments: z.object({ failed: count, pending: count, unfulfilled: count }).nullable().optional(),
  cleanupReview: count.nullable().optional(),
})
export type Snapshot = z.infer<typeof snapshotSchema>
