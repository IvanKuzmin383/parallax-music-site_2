-- Готовые файлы прежней версии остаются доступными до исходного срока.
ALTER TABLE tools_mastering_files
  ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT 'ready' CHECK (state IN ('pending', 'ready')),
  ADD COLUMN IF NOT EXISTS volume TEXT,
  ADD COLUMN IF NOT EXISTS content_sha256 TEXT,
  ADD COLUMN IF NOT EXISTS cleanup_retry_at TIMESTAMPTZ;

-- До фиксации списания файл скрыт и тип использованного скачивания ещё не определён.
ALTER TABLE tools_mastering_files ALTER COLUMN used DROP NOT NULL;
ALTER TABLE tools_mastering_files ADD CONSTRAINT tools_mastering_ready_used
  CHECK ((state = 'pending' AND used IS NULL) OR (state = 'ready' AND used IS NOT NULL));

CREATE INDEX IF NOT EXISTS idx_mastering_files_content
  ON tools_mastering_files (user_id, content_sha256, expires_at DESC)
  WHERE state = 'ready' AND content_sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mastering_files_storage
  ON tools_mastering_files (LOWER(user_id), LOWER(storage_name));
