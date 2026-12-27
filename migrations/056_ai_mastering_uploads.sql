-- Журнал новых загрузок. Пустая причина не даёт разрешения на удаление.
CREATE TABLE IF NOT EXISTS ai_mastering_uploads (
  id TEXT PRIMARY KEY,
  order_id TEXT UNIQUE,
  volume TEXT NOT NULL,
  reason TEXT CHECK (reason IN ('upload_failed', 'declined')),
  cleanup_after TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (reason <> 'declined' OR order_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_ai_mastering_uploads_cleanup
  ON ai_mastering_uploads(cleanup_after) WHERE cleanup_after IS NOT NULL;
