-- Переживает удаление кабинета. Без паспортных данных и внешнего ключа на анкету.
CREATE TABLE IF NOT EXISTS cabinet_kyc_document_cleanup (
  storage_key TEXT PRIMARY KEY,
  retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kyc_document_cleanup_retry
  ON cabinet_kyc_document_cleanup (retry_at);

CREATE OR REPLACE FUNCTION queue_deleted_kyc_document() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO cabinet_kyc_document_cleanup (storage_key)
  VALUES (OLD.document_storage_key) ON CONFLICT (storage_key) DO NOTHING;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS queue_deleted_kyc_document ON cabinet_kyc_applications;
CREATE TRIGGER queue_deleted_kyc_document
  AFTER DELETE ON cabinet_kyc_applications
  FOR EACH ROW WHEN (OLD.document_storage_key IS NOT NULL AND OLD.document_deleted_at IS NULL)
  EXECUTE FUNCTION queue_deleted_kyc_document();
