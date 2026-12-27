-- Согласованные условия релиза не меняются при сохранении правок мастера.
ALTER TABLE releases ADD COLUMN IF NOT EXISTS pricing_snapshot JSONB;

-- Артист мог уже поменять дату в редактируемом релизе. Берём день из
-- последней подтверждённой версии. Повреждение старой записи истории
-- не должно останавливать миграцию. Денежные суммы восстанавливаются по заказам.
DO $$
DECLARE
  v RECORD;
  agreed_day TEXT;
BEGIN
  FOR v IN
    SELECT DISTINCT ON (r.id) r.id, h.snapshot_json
    FROM releases r JOIN release_entity_versions h ON h.release_id = r.id
    WHERE r.pricing_snapshot IS NULL AND r.status IN ('upload_pending', 'rejected', 'draft')
      AND h.reason IN ('submit_moderation', 'resubmit_after_revision', 'user_recall_to_draft', 'admin_status_change')
    ORDER BY r.id, h.version_no DESC
  LOOP
    BEGIN
      agreed_day := v.snapshot_json::jsonb #>> '{release,releaseDate}';
    EXCEPTION WHEN invalid_text_representation THEN
      CONTINUE;
    END;
    IF agreed_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      UPDATE releases SET pricing_snapshot = jsonb_build_object('date', agreed_day)
      WHERE id = v.id AND pricing_snapshot IS NULL;
    END IF;
  END LOOP;
END $$;

-- При отсутствии истории оплаченный день берётся из заказа.
-- Для остальных отправленных релизов сохраняем назначенный день.
UPDATE releases
SET pricing_snapshot = jsonb_build_object('date', release_date)
WHERE pricing_snapshot IS NULL AND release_date IS NOT NULL
  AND ((bundle_order_id IS NULL AND status IN ('upload_pending', 'rejected'))
    OR status IN ('on_moderation', 'sent_to_platforms', 'approved_by_platforms', 'released', 'postponed'));
